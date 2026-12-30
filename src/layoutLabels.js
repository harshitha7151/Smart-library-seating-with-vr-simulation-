// Display names derived from stable fourth-floor IDs. The reference plan does
// not provide unique physical table numbers for these groups.
export function tableDisplayLabel(table, compact = false) {
  const id = String(table?.id ?? "");
  const recorded = String(table?.label ?? "").trim();
  if (recorded && !(recorded === "T" && /^F4-T\d+$/.test(id))) return recorded;

  let match = /^F4-T(\d+)$/.exec(id);
  if (match) return `T${match[1]}`;
  match = /^F4-UPPER-(\d+)$/.exec(id);
  if (match) return compact ? `U${match[1]}` : `Upper study ${match[1]} (U${match[1]})`;
  match = /^F4-OPEN-(\d+)$/.exec(id);
  if (match) return compact ? `O${match[1]}` : `Open area ${match[1]} (O${match[1]})`;
  match = /^F4-ROUND-(\d+)$/.exec(id);
  if (match) return compact ? `R${match[1]}` : `Round table ${match[1]} (R${match[1]})`;
  if (id === "F4-PERIMETER") return compact ? "P" : "Perimeter seats (P)";
  return id || "Table";
}
