const uuid =
  "[0-9a-f]{8}(?:[0-9a-f]{24}|-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})";
const bareId = new RegExp(`^${uuid}$`, "i");
const fileId = new RegExp(`(${uuid})$`, "i");
const normalized = (value: string) => value.normalize("NFC").trim();
const normalizeId = (value: string) => value.replaceAll("-", "").toLowerCase();

export function notionName(name: string) {
  const match = fileId.exec(name);
  return match
    ? {
        title: name.slice(0, match.index).trim() || name,
        id: normalizeId(match[0]),
      }
    : { title: name.trim() };
}

export const isPageIdColumn = (name: string) =>
  /^(?:(?:notion|page|notion page)[ _-]?)?(?:id|uuid)$|^(?:notion|page|notion page)[ _-]?(?:url|link)$|^页面\s*(?:ID|链接|地址)$/i.test(
    name,
  );

function pageReference(value: string): string | undefined {
  if (bareId.test(value)) return normalizeId(value);
  const target = value.split(/[?#]/, 1)[0];
  const notionUrl = /^https?:\/\/(?:[\w-]+\.)*notion\.(?:so|site)\//i.test(
    target,
  );
  const localFile = !/^\w+:/.test(target) && /\.(?:md|markdown)$/i.test(target);
  if (!notionUrl && !localFile) return;
  const match = fileId.exec(target.replace(/\.(?:md|markdown)$|\/$/i, ""));
  return match ? normalizeId(match[0]) : undefined;
}

function rowTitle(value: string) {
  const link =
    /^\[(.*)\]\(<?(.+?)>?\)$/.exec(value) ?? /^(.*?)\s+\((.+)\)$/.exec(value);
  const id = pageReference(link?.[2] ?? value);
  return { title: id && link ? link[1].trim() : value, id };
}

export interface NotionRowPage {
  base: string;
  id?: string;
  title: string;
  properties: Map<number, string>;
}

export function splitRowProperties(
  body: string,
  headers: Map<string, number | null>,
) {
  const lines = body.split("\n");
  const properties = new Map<number, string>();
  let end = 0;
  while (end < lines.length && !lines[end].trim()) end++;
  const start = end;
  for (; end < lines.length; end++) {
    const field = /^([^:：]+?)(?::(?:\s+|$)|：\s*)(.*)$/.exec(lines[end]);
    if (!field) break;
    const column = headers.get(normalized(field[1]));
    if (column == null) break;
    if (properties.has(column))
      return { properties: new Map<number, string>(), body };
    properties.set(column, normalized(field[2]));
  }
  return { properties, body: end > start ? lines.slice(end).join("\n") : body };
}

function groupBy<T>(items: Iterable<T>, key: (item: T) => string) {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const name = key(item);
    const group = groups.get(name);
    if (group) group.push(item);
    else groups.set(name, [item]);
  }
  return groups;
}

export function rowPropertiesAgree(page: NotionRowPage, record: string[]) {
  for (const [column, value] of page.properties)
    if (normalized(record[column] ?? "") !== value) return false;
  return true;
}

export function matchNotionRows<P extends NotionRowPage>(
  headers: string[],
  records: string[][],
  pages: P[],
) {
  const byId = groupBy(pages, (page) => page.id ?? "");
  const idColumns = headers.flatMap((name, i) =>
    i > 0 && isPageIdColumn(name) ? [i] : [],
  );
  const rows = records.map((record) => {
    const { title, id } = rowTitle((record[0] ?? "").trim());
    const ids = new Set(id ? [id] : []);
    for (const index of idColumns) {
      const cell = (record[index] ?? "").trim();
      const ref = rowTitle(cell).id;
      // A generic ID column can belong to another system. Only use such an
      // ID as page identity when it also occurs in an exported filename.
      if (ref && (!/^(id|uuid)$/i.test(headers[index]) || byId.has(ref)))
        ids.add(ref);
    }
    return { title, record, ids };
  });
  type Row = (typeof rows)[number];
  const matches = new Map<Row, P>();
  const ambiguous = new Set<string>();
  const explicit = groupBy(
    rows.flatMap((row) => [...row.ids].map((id) => ({ row, id }))),
    (claim) => claim.id,
  );
  for (const [id, claims] of explicit) {
    const candidates = byId.get(id) ?? [];
    if (
      claims.length === 1 &&
      claims[0].row.ids.size === 1 &&
      candidates.length === 1
    )
      matches.set(claims[0].row, candidates[0]);
    else for (const { row } of claims) ambiguous.add(row.title);
  }
  const byTitle = groupBy(rows, (row) => normalized(row.title));
  const unclaimed = pages.filter((page) => !page.id || !explicit.has(page.id));
  const extraPages: P[] = [];
  for (const [title, candidates] of groupBy(unclaimed, (page) =>
    normalized(page.title),
  )) {
    const group = byTitle.get(title);
    if (!group) {
      extraPages.push(...candidates);
      continue;
    }
    const remaining = new Set(group.filter((row) => !row.ids.size));
    const details = new Set(candidates);
    const assign = (row: Row, page: P) => {
      matches.set(row, page);
      remaining.delete(row);
      details.delete(page);
    };
    const byProperty = new Map<number, Map<string, Row[]>>();
    const candidatesFor = (page: P) => {
      let shortest: Row[] | undefined;
      for (const [column, value] of page.properties) {
        let index = byProperty.get(column);
        if (!index) {
          index = groupBy(remaining, (row) =>
            normalized(row.record[column] ?? ""),
          );
          byProperty.set(column, index);
        }
        const rows = index.get(value);
        if (!rows) return [];
        if (!shortest || rows.length < shortest.length) shortest = rows;
      }
      return shortest ?? [];
    };
    // Only commit unique claims. A less specific page can become identifiable
    // after a more specific page has claimed its row.
    while (details.size && remaining.size) {
      const claims = new Map<Row, P | null>();
      for (const page of details) {
        let only: Row | undefined;
        for (const row of candidatesFor(page)) {
          if (!remaining.has(row) || !rowPropertiesAgree(page, row.record))
            continue;
          if (only) {
            only = undefined;
            break;
          }
          only = row;
        }
        if (only) claims.set(only, claims.has(only) ? null : page);
      }
      const before = remaining.size;
      for (const [row, page] of claims) if (page) assign(row, page);
      if (remaining.size === before) break;
    }
    if (remaining.size === 1 && details.size === 1) {
      const [row] = remaining;
      const [page] = details;
      if (
        rowPropertiesAgree(page, row.record) ||
        (group.length === 1 && candidates.length === 1)
      )
        assign(row, page);
    }
    if (details.size) ambiguous.add(title);
  }
  return {
    rows: rows.map((row) => ({ title: row.title, page: matches.get(row) })),
    extraPages: extraPages.sort((a, b) => a.base.localeCompare(b.base)),
    ambiguous,
  };
}
