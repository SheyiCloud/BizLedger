# BizLedger

A simple, secure business finance tracker built entirely on **AWS serverless services**. Small business owners record income and expenses and see their total income, total expenses and remaining balance at a glance.

**Live demo:** `<https://d1z0lqca7nz5le.cloudfront.net/>`

![Architecture diagram](docs/architecture-diagram.png)

## Features

- Sign up, email verification and login through Amazon Cognito (Hosted UI)
- Record income and expenses with a category, description and date
- Dashboard with total income, total expenses, balance and spending by category
- Transaction history with delete
- **Each user can only access their own records**

## Architecture

| Service | Role |
|---|---|
| **Amazon S3** | Stores the static website files in a private bucket |
| **Amazon CloudFront** | Serves the site over HTTPS; the bucket is reachable only through it (Origin Access Control) |
| **Amazon Cognito** | Registers users, verifies emails, issues tokens (authorization code flow with PKCE) |
| **Amazon API Gateway (HTTP API)** | Exposes `GET`, `POST`, `DELETE /transactions`; a JWT authorizer validates every request |
| **AWS Lambda (Python 3.12)** | Validates input, saves and deletes transactions, calculates totals and balance |
| **Amazon DynamoDB** | Stores transactions (partition key `user_id`, sort key `transaction_id`) |
| **AWS IAM** | Least-privilege role for Lambda: `PutItem`, `Query`, `DeleteItem` on one table |
| **Amazon CloudWatch** | Lambda logs and troubleshooting |

**Request flow:** Browser -> CloudFront -> S3 (pages). Browser -> Cognito (login, tokens). Browser -> API Gateway (access token) -> Lambda -> DynamoDB.

## Security decisions

- Passwords exist only in Cognito, never in this code or in DynamoDB.
- Public SPA app client with **no client secret**; PKCE protects the code exchange.
- The JWT authorizer rejects missing or invalid tokens before Lambda runs.
- Lambda takes the owner from the token's `sub` claim and **ignores any user ID sent by the browser**.
- Every DynamoDB call is keyed on that user ID, so users cannot read or delete each other's data.
- Least-privilege IAM: no `Scan`, one table only.
- Private S3 bucket (Block all public access) behind CloudFront with OAC.
- CORS allows only the site's own origins.
- No credentials in the frontend or in Git (`config.js` is ignored).

## Repository structure

```
frontend/   HTML, CSS and JavaScript (index.html, dashboard.html, css/, js/)
backend/    Lambda function (lambda_function.py)
docs/       Architecture diagram, screenshots, project documentation
```

## Deploy it yourself

1. **DynamoDB:** table with partition key `user_id` (String) and sort key `transaction_id` (String), on-demand.
2. **Cognito:** user pool (email sign-in), SPA app client with no secret, Hosted UI domain, scopes `openid email profile`, callback and sign-out URLs.
3. **Lambda:** create the function from `backend/lambda_function.py`, set `TABLE_NAME`, and attach a least-privilege DynamoDB policy.
4. **API Gateway:** HTTP API with three routes, the Lambda integration, a JWT authorizer (issuer: your user pool, audience: your app client ID) and CORS.
5. **Frontend config:** copy `frontend/js/config.example.js` to `frontend/js/config.js` and fill in your Cognito domain, client ID and API URL.
6. **S3 and CloudFront:** private bucket, upload the `frontend/` contents to the bucket root, create a CloudFront distribution with OAC and default root object `index.html`, then add the CloudFront URL to the Cognito callback URLs and API CORS origins.
7. After any file change: upload to S3 and create a CloudFront invalidation for `/*`.

## Problems I solved

| Problem | Cause | Fix |
|---|---|---|
| `redirect_mismatch` on login | Callback URL did not match exactly (`127.0.0.1` vs `localhost`, missing CloudFront URL) | Registered the exact URLs in the app client |
| "Could not reach the server" | CORS origin missing | Added the correct origins in API Gateway |
| Lambda `Query condition missed key schema element` | Key names in code did not match the table | Aligned names across DynamoDB, Lambda and frontend |
| `invalid_scope` | App client did not allow all requested scopes | Enabled openid, email and profile |
| Old files after upload | CloudFront cache | Invalidation for `/*` |

## Testing

- Two accounts see only their own data (different `user_id` values in DynamoDB)
- A request without a token returns 401 and Lambda does not run
- Invalid input (negative amount, bad category) is rejected with 400
- Deleting another user's ID returns 404
- The direct S3 URL returns Access Denied

## AI assistance

The application code (frontend and Lambda function) was generated with AI assistance, then configured, tested and debugged by me. My focus was the cloud infrastructure: database design, authentication, least-privilege IAM, API authorization, CORS, private hosting behind CloudFront, troubleshooting and documentation.

## Future improvements

- Infrastructure as code (AWS SAM or Terraform)
- CI/CD with GitHub Actions (sync to S3, invalidate CloudFront)
- Custom domain, WAF rules, CloudWatch alarms
- Custom login pages and monthly summaries

