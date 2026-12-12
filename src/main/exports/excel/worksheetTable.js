import { WORKBOOK_CONFIG as config } from './workbookConfig.js';

const FONT = { name: config.FONT_NAME, size: config.FONT_SIZE };
const ALIGNMENT = { vertical: 'top', wrapText: true };
const BORDER_EDGE = { style: 'thin', color: { argb: config.TABLE_BORDER_COLOR } };
const TABLE_BORDER = { top: BORDER_EDGE, right: BORDER_EDGE, bottom: BORDER_EDGE, left: BORDER_EDGE };
const BOLD_WIDTH_SCALE = 1.08;
const NARROW_GLYPHS = /[ .,:;!|il]/u;
const WIDE_GLYPHS = /[MW@%ЖМФШЩЮжмфшщю]/u;
const FULLWIDTH_GLYPHS = /[\u2e80-\u9fff\uac00-\ud7af\uff01-\uff60\u{1f300}-\u{1faff}]/u;

function textLines(value) {
  return String(value ?? '').split(/\r\n?|\n/);
}

function lineWidth(text) {
  let units = 0;
  for (const glyph of text) {
    if (glyph === '\t') units += 4;
    else if (NARROW_GLYPHS.test(glyph)) units += 0.55;
    else if (WIDE_GLYPHS.test(glyph)) units += 1.4;
    else if (FULLWIDTH_GLYPHS.test(glyph)) units += 2;
    else units++;
  }
  // Excel measures column widths using the default 11-point font.
  return units * config.FONT_SIZE / 11;
}

function wrappedLines(text, width) {
  let lines = 1;
  let available = width;
  for (const token of text.match(/\S+|\s+/g) ?? []) {
    const tokenWidth = lineWidth(token);
    if (token.trim() && tokenWidth > available) {
      if (available < width) lines++;
      const extraLines = Math.ceil(tokenWidth / width) - 1;
      lines += extraLines;
      available = width - (tokenWidth - extraLines * width);
    } else {
      available = Math.max(0, available - tokenWidth);
    }
  }
  return lines;
}

// Streaming sheets write widths with the first row. Measure the snapshot before creating any cells.
function columnWidths(columns, rows, format, filterPadding) {
  const widths = columns.map(({ label }) => lineWidth(label) * BOLD_WIDTH_SCALE + config.CELL_PADDING + filterPadding);
  for (const item of rows) {
    const values = format(item);
    for (const [index, column] of columns.entries()) {
      if (widths[index] >= config.MAX_COLUMN_WIDTH) continue;
      for (const line of textLines(values[column.key])) {
        widths[index] = Math.max(widths[index], lineWidth(line) + config.CELL_PADDING);
      }
    }
  }
  return widths.map(width => Math.max(config.MIN_COLUMN_WIDTH, Math.min(config.MAX_COLUMN_WIDTH, Math.ceil(width))));
}

function fitRow(row, widths, padding, scale) {
  let lines = 1;
  for (let column = 0; column < widths.length; column++) {
    const cell = row.getCell(column + 1);
    cell.border = TABLE_BORDER;
    const capacity = (widths[column] - config.CELL_PADDING - padding) / scale;
    const height = textLines(cell.value).reduce((count, line) => count + wrappedLines(line, capacity), 0);
    lines = Math.max(lines, height);
  }
  row.height = Math.min(config.MAX_ROW_HEIGHT, lines * config.LINE_HEIGHT + config.ROW_PADDING);
}

export function createTableWriter(workbook, name, columns, rows, { autoFilter = false, format = item => item, decorate } = {}) {
  const filterPadding = autoFilter ? config.FILTER_PADDING : 0;
  const widths = columnWidths(columns, rows, format, filterPadding);
  const views = autoFilter ? [{ state: 'frozen', ySplit: config.HEADER_ROW }] : [];
  const sheet = workbook.addWorksheet(name, { views });
  sheet.columns = columns.map(({ key, label }, index) => ({ key, header: label, width: widths[index] }));
  const header = sheet.getRow(config.HEADER_ROW);
  header.alignment = ALIGNMENT;
  header.font = { ...FONT, bold: true };

  if (autoFilter) {
    sheet.autoFilter = { from: { row: config.HEADER_ROW, column: 1 }, to: { row: config.HEADER_ROW, column: columns.length } };
    header.font = { ...header.font, color: { argb: config.HEADER_TEXT_COLOR } };
    header.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: config.HEADER_FILL_COLOR } };
  }
  fitRow(header, widths, filterPadding, BOLD_WIDTH_SCALE);
  header.commit();
  return item => {
    const row = sheet.addRow(format(item));
    row.alignment = ALIGNMENT;
    row.font = FONT;
    decorate?.(row, item);
    fitRow(row, widths, 0, 1);
    row.commit();
  };
}
