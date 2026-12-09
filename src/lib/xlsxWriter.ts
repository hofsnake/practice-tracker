import { strToU8, zipSync } from "fflate";
import type { Sheet } from "../domain/exportSheets";

/**
 * Plain .xlsx writer. It follows the same layout that Excel itself and openpyxl write:
 * [Content_Types].xml first, a shared string table, a full styles part, and the usual
 * workbook relationships. An earlier version left several of those out. Excel and
 * LibreOffice refused to open that file.
 */

const XML_HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const NS_MAIN = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const NS_REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const NS_PKG_REL = "http://schemas.openxmlformats.org/package/2006/relationships";

/** Characters XML 1.0 does not allow. Excel rejects the whole file if one gets in. */
const BAD_XML_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g;

/** Excel allows at most this many characters in one cell. */
const MAX_CELL_CHARS = 32000;

export function cleanText(value: string): string {
  return value.replace(BAD_XML_CHARS, "").slice(0, MAX_CELL_CHARS);
}

function escapeXml(value: string): string {
  return cleanText(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function columnName(index: number): string {
  let n = index + 1;
  let name = "";
  while (n > 0) {
    const rem = (n - 1) % 26;
    name = String.fromCharCode(65 + rem) + name;
    n = Math.floor((n - 1) / 26);
  }
  return name;
}

/** Sheet names: no \ / * ? : [ ], not blank, max 31 characters, no leading or trailing apostrophe, no repeats. */
export function uniqueSheetNames(names: readonly string[]): string[] {
  const used = new Set<string>();
  return names.map((raw) => {
    let base = cleanText(raw).replace(/[\\/*?:[\]]/g, " ").replace(/^'+|'+$/g, "").trim() || "Sheet";
    base = base.slice(0, 31);
    let name = base;
    let n = 2;
    while (used.has(name.toLowerCase())) {
      const tail = ` ${n}`;
      name = base.slice(0, 31 - tail.length) + tail;
      n += 1;
    }
    used.add(name.toLowerCase());
    return name;
  });
}

function columnWidths(rows: (string | number)[][]): number[] {
  const widths: number[] = [];
  for (const row of rows.slice(0, 200)) {
    row.forEach((value, index) => {
      const length = String(value).length;
      widths[index] = Math.max(widths[index] ?? 8, Math.min(length + 2, 60));
    });
  }
  return widths;
}

class SharedStrings {
  private readonly index = new Map<string, number>();
  private readonly list: string[] = [];
  count = 0;

  add(text: string): number {
    this.count += 1;
    const known = this.index.get(text);
    if (known !== undefined) return known;
    const id = this.list.length;
    this.list.push(text);
    this.index.set(text, id);
    return id;
  }

  xml(): string {
    const items = this.list.map((text) => `<si><t xml:space="preserve">${escapeXml(text)}</t></si>`).join("");
    return `${XML_HEAD}<sst xmlns="${NS_MAIN}" count="${this.count}" uniqueCount="${this.list.length}">${items}</sst>`;
  }
}

function worksheetXml(rows: (string | number)[][], strings: SharedStrings): string {
  const widths = columnWidths(rows);
  const columnCount = Math.max(1, ...rows.map((row) => row.length));
  const lastRef = `${columnName(columnCount - 1)}${Math.max(1, rows.length)}`;

  const body = rows
    .map((row, rowIndex) => {
      const cells = row
        .map((value, columnIndex) => {
          const ref = `${columnName(columnIndex)}${rowIndex + 1}`;
          const style = rowIndex === 0 ? ' s="1"' : "";
          if (typeof value === "number" && Number.isFinite(value)) {
            return `<c r="${ref}"${style}><v>${value}</v></c>`;
          }
          const text = cleanText(String(value));
          if (text === "") return style ? `<c r="${ref}"${style}/>` : "";
          return `<c r="${ref}"${style} t="s"><v>${strings.add(text)}</v></c>`;
        })
        .join("");
      return `<row r="${rowIndex + 1}">${cells}</row>`;
    })
    .join("");

  const cols = widths
    .map((width, index) => `<col min="${index + 1}" max="${index + 1}" width="${width}" customWidth="1"/>`)
    .join("");

  return `${XML_HEAD}<worksheet xmlns="${NS_MAIN}" xmlns:r="${NS_REL}"><dimension ref="A1:${lastRef}"/><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="A2" sqref="A2"/></sheetView></sheetViews><sheetFormatPr defaultRowHeight="15"/>${cols ? `<cols>${cols}</cols>` : ""}<sheetData>${body}</sheetData><pageMargins left="0.7" right="0.7" top="0.75" bottom="0.75" header="0.3" footer="0.3"/></worksheet>`;
}

const STYLES = `${XML_HEAD}<styleSheet xmlns="${NS_MAIN}"><fonts count="2"><font><sz val="11"/><color theme="1"/><name val="Calibri"/><family val="2"/><scheme val="minor"/></font><font><b/><sz val="11"/><color theme="1"/><name val="Calibri"/><family val="2"/><scheme val="minor"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles><dxfs count="0"/><tableStyles count="0" defaultTableStyle="TableStyleMedium9" defaultPivotStyle="PivotStyleLight16"/></styleSheet>`;

/** Build a real .xlsx file from plain rows. Does not read or parse uploaded spreadsheets. */
export function buildXlsx(sheets: readonly Sheet[]): Uint8Array {
  const strings = new SharedStrings();
  const names = uniqueSheetNames(sheets.map((sheet) => sheet.name));
  const sheetFiles: Record<string, Uint8Array> = {};
  const workbookSheets: string[] = [];
  const workbookRels: string[] = [];
  const overrides: string[] = [];

  sheets.forEach((sheet, index) => {
    const id = index + 1;
    const path = `xl/worksheets/sheet${id}.xml`;
    sheetFiles[path] = strToU8(worksheetXml(sheet.rows, strings));
    workbookSheets.push(`<sheet name="${escapeXml(names[index])}" sheetId="${id}" r:id="rId${id}"/>`);
    workbookRels.push(
      `<Relationship Id="rId${id}" Type="${NS_REL}/worksheet" Target="worksheets/sheet${id}.xml"/>`,
    );
    overrides.push(
      `<Override PartName="/${path}" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`,
    );
  });

  const stylesId = sheets.length + 1;
  const stringsId = sheets.length + 2;
  workbookRels.push(`<Relationship Id="rId${stylesId}" Type="${NS_REL}/styles" Target="styles.xml"/>`);
  workbookRels.push(`<Relationship Id="rId${stringsId}" Type="${NS_REL}/sharedStrings" Target="sharedStrings.xml"/>`);

  // Insertion order is the order inside the zip. [Content_Types].xml goes first, as Excel writes it.
  const files: Record<string, Uint8Array> = {};
  files["[Content_Types].xml"] = strToU8(
    `${XML_HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>${overrides.join("")}<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/><Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/></Types>`,
  );
  files["_rels/.rels"] = strToU8(
    `${XML_HEAD}<Relationships xmlns="${NS_PKG_REL}"><Relationship Id="rId1" Type="${NS_REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
  );
  files["xl/workbook.xml"] = strToU8(
    `${XML_HEAD}<workbook xmlns="${NS_MAIN}" xmlns:r="${NS_REL}"><bookViews><workbookView xWindow="0" yWindow="0" windowWidth="24000" windowHeight="12000"/></bookViews><sheets>${workbookSheets.join("")}</sheets></workbook>`,
  );
  files["xl/_rels/workbook.xml.rels"] = strToU8(
    `${XML_HEAD}<Relationships xmlns="${NS_PKG_REL}">${workbookRels.join("")}</Relationships>`,
  );
  Object.assign(files, sheetFiles);
  files["xl/styles.xml"] = strToU8(STYLES);
  files["xl/sharedStrings.xml"] = strToU8(strings.xml());

  return zipSync(files, { level: 6 });
}

export const XLSX_MIME = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

export function downloadXlsx(sheets: readonly Sheet[], filename: string): void {
  const bytes = buildXlsx(sheets);
  const blob = new Blob([Uint8Array.from(bytes)], { type: XLSX_MIME });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.rel = "noopener";
  document.body.append(link);
  link.click();
  link.remove();
  // Some phones and browsers still need the link after the click. Free it later, not right away.
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
