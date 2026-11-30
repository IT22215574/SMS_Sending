'use strict';
const ExcelJS = require('exceljs');
const { normalizePhone } = require('./phone');
const MAX_CONTACTS = 10000;
function validateContacts(rows) {
  if (!Array.isArray(rows) || !rows.length || rows.length > MAX_CONTACTS) throw new Error('Provide between 1 and 10,000 contacts.');
  const phones = new Set();
  return rows.map((row, index) => {
    const name = String(row.name ?? '').trim();
    // Excel may remove the leading zero from a numeric cell.
    let phone = String(row.phone ?? '').trim();
    if (/^7\d{8}$/.test(phone)) phone = '0' + phone;
    try { phone = normalizePhone(phone); } catch (error) { throw new Error(`Row ${index + 2}: ${error.message}`); }
    if (name.length > 100) throw new Error(`Row ${index + 2}: names must be 100 characters or fewer.`);
    if (phones.has(phone)) throw new Error(`Row ${index + 2}: duplicate phone number ${phone}.`);
    phones.add(phone);
    return { name, phone };
  });
}
function parseCsv(text) {
  text = text.replace(/^\uFEFF/, '');
  const rows = []; let row = [], value = '', quoted = false, ended = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') { if (text[i + 1] === '"') { value += '"'; i++; } else { quoted = false; ended = true; } }
      else value += ch;
    } else if (ch === ',' || ch === '\r' || ch === '\n') {
      row.push(value); value = ''; ended = false;
      if (ch !== ',') { if (row.some(v => v !== '')) rows.push(row); row = []; if (ch === '\r' && text[i + 1] === '\n') i++; }
    } else if (ch === '"' && !value && !ended) quoted = true;
    else { if (ended || ch === '"') throw new Error('Invalid CSV quoting. Save the file as CSV again.'); value += ch; }
  }
  if (quoted) throw new Error('The CSV contains an unfinished quoted field.');
  row.push(value); if (row.some(v => v !== '')) rows.push(row);
  return rows;
}
async function readContacts(buffer, format) {
  let rows;
  if (format === 'csv') rows = parseCsv(buffer.toString('utf8'));
  else if (format === 'xlsx') {
    const workbook = new ExcelJS.Workbook(); await workbook.xlsx.load(buffer);
    const sheet = workbook.worksheets[0];
    if (!sheet || sheet.rowCount > MAX_CONTACTS + 1) throw new Error('Use a worksheet with at most 10,000 contacts.');
    rows = [];
    sheet.eachRow(row => {
      const values = [];
      for (let i = 1; i <= row.cellCount; i++) {
        const value = row.getCell(i).value;
        if (value !== null && typeof value === 'object') throw new Error(`Row ${row.number}: use plain text or numbers, without formulas.`);
        values.push(value == null ? '' : String(value));
      }
      if (values.some(Boolean)) rows.push(values);
    });
  } else throw new Error('Choose a CSV or Excel (.xlsx) file.');
  const header = rows.shift()?.map(v => v.trim().toLowerCase());
  if (!header || header.length !== 2 || !header.includes('name') || !header.includes('phone')) throw new Error('The first row must contain exactly two columns: name and phone. Download a template first.');
  return validateContacts(rows.map((row, index) => {
    if (row.length > 2) throw new Error(`Row ${index + 2}: expected only name and phone.`);
    let name = row[header.indexOf('name')] || '';
    // Reverse the spreadsheet-safe prefix used by our CSV exporter.
    if (/^'[=+\-@\t\r]/.test(name)) name = name.slice(1);
    return { name, phone: row[header.indexOf('phone')] };
  }));
}
async function writeContacts(contacts, format) {
  if (format === 'csv') {
    const quote = value => '"' + String(value).replace(/"/g, '""') + '"';
    return '\uFEFFname,phone\r\n' + contacts.map(c => [quote(/^[=+\-@\t\r]/.test(c.name) ? "'" + c.name : c.name), quote(c.phone)].join(',')).join('\r\n') + '\r\n';
  }
  if (format !== 'xlsx') throw new Error('Choose CSV or Excel.');
  const workbook = new ExcelJS.Workbook(); const sheet = workbook.addWorksheet('Contacts');
  sheet.columns = [{ header: 'name', key: 'name', width: 32 }, { header: 'phone', key: 'phone', width: 20 }];
  sheet.getColumn('phone').numFmt = '@';
  contacts.forEach(c => sheet.addRow({ name: c.name, phone: c.phone }));
  sheet.getRow(1).font = { bold: true };
  return workbook.xlsx.writeBuffer();
}
module.exports = { readContacts, writeContacts, validateContacts, parseCsv };
