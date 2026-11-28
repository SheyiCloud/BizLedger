import json
import logging
import os
import re
import uuid
from datetime import datetime, timezone
from decimal import Decimal, InvalidOperation
from urllib.parse import unquote

import boto3
from boto3.dynamodb.conditions import Key
from botocore.exceptions import ClientError

logger = logging.getLogger()
logger.setLevel(logging.INFO)

# --- Configuration -------------------------------------------------------
TABLE_NAME = os.environ.get("TABLE_NAME", "BizLedgerTransactions")
table = boto3.resource("dynamodb").Table(TABLE_NAME)

# Key names: these MUST match the key names you gave the DynamoDB table.
PK = "user_id"
SK = "transaction_id"

TYPES = {"income", "expense"}
CATEGORIES = {
    "Sales", "Services", "Rent", "Supplies",
    "Transport", "Utilities", "Marketing", "Other",
}
DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")


# --- Helpers -------------------------------------------------------------
def _json_default(obj):
    """DynamoDB returns Decimal; JSON needs int or float."""
    if isinstance(obj, Decimal):
        return int(obj) if obj == obj.to_integral_value() else float(obj)
    raise TypeError(f"Not serializable: {type(obj)}")


def respond(status, body):
    # CORS headers are handled by API Gateway, so we don't add them here.
    return {
        "statusCode": status,
        "headers": {"Content-Type": "application/json"},
        "body": json.dumps(body, default=_json_default),
    }


def validate(body):
    """Return (clean_item_fields, error_message)."""
    if not isinstance(body, dict):
        return None, "Request body must be a JSON object."

    t = body.get("type")
    if t not in TYPES:
        return None, "type must be 'income' or 'expense'."

    raw_amount = body.get("amount")
    if isinstance(raw_amount, bool) or raw_amount is None:
        return None, "amount must be a number greater than 0."
    try:
        amount = Decimal(str(raw_amount))
    except InvalidOperation:
        return None, "amount must be a number greater than 0."
    if not amount.is_finite() or amount <= 0:
        return None, "amount must be a number greater than 0."
    amount = amount.quantize(Decimal("0.01"))
    if amount <= 0 or amount > Decimal("1000000000"):
        return None, "amount is out of the allowed range."

    category = body.get("category")
    if category not in CATEGORIES:
        return None, "category must be one of: " + ", ".join(sorted(CATEGORIES))

    description = body.get("description", "")
    if not isinstance(description, str) or len(description.strip()) > 100:
        return None, "description must be text of 100 characters or fewer."

    date = body.get("transactionDate")
    if not isinstance(date, str) or not DATE_RE.match(date):
        return None, "transactionDate must be in YYYY-MM-DD format."
    try:
        datetime.strptime(date, "%Y-%m-%d")
    except ValueError:
        return None, "transactionDate is not a real date."

    return {
        "type": t,
        "amount": amount,
        "category": category,
        "description": description.strip(),
        "transactionDate": date,
    }, None


# --- Route handlers ------------------------------------------------------
def list_transactions(user_id):
    items = []
    kwargs = {
        "KeyConditionExpression": Key(PK).eq(user_id),
        "ScanIndexForward": False,  # newest first (sort key starts with the date)
    }
    while True:
        resp = table.query(**kwargs)
        items.extend(resp.get("Items", []))
        if "LastEvaluatedKey" not in resp:
            break
        kwargs["ExclusiveStartKey"] = resp["LastEvaluatedKey"]

    total_income = sum((i["amount"] for i in items if i.get("type") == "income"), Decimal("0"))
    total_expenses = sum((i["amount"] for i in items if i.get("type") == "expense"), Decimal("0"))

    return respond(200, {
        "transactions": items,
        "totalIncome": total_income,
        "totalExpenses": total_expenses,
        "balance": total_income - total_expenses,
    })


def create_transaction(user_id, raw_body):
    try:
        body = json.loads(raw_body or "{}")
    except json.JSONDecodeError:
        return respond(400, {"message": "Request body is not valid JSON."})

    fields, error = validate(body)
    if error:
        return respond(400, {"message": error})

    item = {
        PK: user_id,  # from the verified token, never from the body
        SK: f"{fields['transactionDate']}#{uuid.uuid4()}",
        "createdAt": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        **fields,
    }
    table.put_item(Item=item)
    return respond(201, item)


def delete_transaction(user_id, transaction_id):
    if not transaction_id:
        return respond(400, {"message": "transactionId is required."})
    try:
        table.delete_item(
            Key={PK: user_id, SK: transaction_id},
            # Only delete if this user's item really exists; otherwise 404.
            ConditionExpression="attribute_exists(#pk)",
            ExpressionAttributeNames={"#pk": PK},
        )
    except ClientError as e:
        if e.response["Error"]["Code"] == "ConditionalCheckFailedException":
            return respond(404, {"message": "Transaction not found."})
        raise
    return respond(200, {"message": "Deleted."})


# --- Entry point ---------------------------------------------------------
def lambda_handler(event, context):
    try:
        method = event["requestContext"]["http"]["method"]
        user_id = event["requestContext"]["authorizer"]["jwt"]["claims"]["sub"]

        if method == "GET":
            return list_transactions(user_id)
        if method == "POST":
            return create_transaction(user_id, event.get("body"))
        if method == "DELETE":
            tid = (event.get("pathParameters") or {}).get("transactionId")
            return delete_transaction(user_id, unquote(tid) if tid else None)

        return respond(405, {"message": "Method not allowed."})

    except KeyError:
        # No authorizer claims: should never happen behind the JWT authorizer.
        logger.exception("Missing request context or claims")
        return respond(401, {"message": "Unauthorized."})
    except Exception:
        # Full details go to CloudWatch; the user only sees a generic message.
        logger.exception("Unhandled error")
        return respond(500, {"message": "Something went wrong."})
