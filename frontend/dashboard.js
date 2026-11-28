(async function () {
  if (!Auth.isLoggedIn()) { window.location.href = "index.html"; return; } // UX only; the API is the real protection
  const $ = (id) => document.getElementById(id);
  const fmt = (n) => new Intl.NumberFormat(undefined, { style: "currency", currency: window.CONFIG.currency || "USD" }).format(n);
  const CATS = ["Sales", "Services", "Rent", "Supplies", "Transport", "Utilities", "Marketing", "Other"];
  const el = (tag, text, cls) => { const e = document.createElement(tag); if (text != null) e.textContent = text; if (cls) e.className = cls; return e; };

  $("who").textContent = Auth.getUser().name || "";
  $("logout").onclick = Auth.logout;
  $("date").value = new Date().toISOString().slice(0, 10);
  CATS.forEach((c) => { const o = el("option", c); o.value = c; $("category").appendChild(o); });

  function msg(text, ok) { const m = $("msg"); m.textContent = text; m.className = ok ? "ok" : "err"; }

  function render(d) {
    $("income").textContent = fmt(d.totalIncome);
    $("expenses").textContent = fmt(d.totalExpenses);
    $("balance").textContent = fmt(d.balance);
    $("balance").className = d.balance < 0 ? "neg" : "pos";
    const max = Math.max(d.totalIncome, d.totalExpenses, 1);
    $("barIn").style.width = (d.totalIncome / max) * 100 + "%";
    $("barOut").style.width = (d.totalExpenses / max) * 100 + "%";

    // Spending by category
    const sums = {};
    d.transactions.filter((t) => t.type === "expense").forEach((t) => { sums[t.category] = (sums[t.category] || 0) + Number(t.amount); });
    const entries = Object.entries(sums).sort((a, b) => b[1] - a[1]);
    const list = $("cats"); list.replaceChildren();
    if (!entries.length) list.appendChild(el("p", "No expenses yet.", "muted"));
    entries.forEach(([name, val]) => {
      const row = el("div", null, "catrow"), bar = el("div", null, "bar"), fill = el("div", null, "fill out");
      fill.style.width = (val / entries[0][1]) * 100 + "%";
      bar.appendChild(fill);
      row.append(el("span", name), bar, el("span", fmt(val), "right"));
      list.appendChild(row);
    });

    // History table (text only, never innerHTML)
    const body = $("rows"); body.replaceChildren();
    if (!d.transactions.length) { const tr = body.insertRow(); const td = tr.insertCell(); td.textContent = "No transactions yet."; td.colSpan = 6; }
    d.transactions.forEach((t) => {
      const tr = body.insertRow();
      const add = (text, cls) => { const td = tr.insertCell(); td.textContent = text; if (cls) td.className = cls; };
      add(t.transactionDate);
      add(t.type, "badge " + t.type);
      add(t.category);
      add(t.description || "-");
      add((t.type === "income" ? "+" : "-") + fmt(t.amount), t.type);
      const td = tr.insertCell(), b = el("button", "Delete", "ghost small");
      b.onclick = async () => {
        if (!confirm("Delete this transaction?")) return;
        try { await Api.remove(t.transaction_id); msg("Deleted.", true); await load(); } catch (e) { msg(e.message); }
      };
      td.appendChild(b);
    });
  }

  async function load() { try { render(await Api.list()); } catch (e) { msg(e.message); } }

  $("form").addEventListener("submit", async (e) => {
    e.preventDefault();
    try {
      await Api.create({
        type: document.querySelector("input[name=type]:checked").value,
        amount: Number($("amount").value),
        category: $("category").value,
        description: $("description").value,
        transactionDate: $("date").value,
      });
      $("amount").value = ""; $("description").value = "";
      msg("Saved.", true);
      await load();
    } catch (err) { msg(err.message); }
  });

  load();
})();
