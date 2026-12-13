import { deflateRawSync } from 'node:zlib';

const xmlDeclaration = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const word = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const officeRels = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const packageRels = 'http://schemas.openxmlformats.org/package/2006/relationships';
const insideWidth = 10078;
const localDateTime = new Intl.DateTimeFormat('zh-TW', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Taipei' });

function xml(value) {
  return String(value).toWellFormed().replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '\ufffd')
    .replace(/[&<>]/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[character]);
}

function paragraph(text, { style = '', bold = false } = {}) {
  const properties = style ? `<w:pPr><w:pStyle w:val="${style}"/></w:pPr>` : '';
  const runProperties = bold ? '<w:rPr><w:b/></w:rPr>' : '';
  const segments = String(text).split(/\r\n|\r|\n/)
    .map((line) => line.split('\t').map((value) => `<w:t xml:space="preserve">${xml(value)}</w:t>`).join('<w:tab/>'));
  return `<w:p>${properties}<w:r>${runProperties}${segments.join('<w:br/>')}</w:r></w:p>`;
}

function table([header, ...rows], sizes = []) {
  const widths = sizes.length === header.length ? sizes : header.map(() => Math.floor(insideWidth / header.length));
  const borders = ['top', 'left', 'bottom', 'right', 'insideH', 'insideV']
    .map((side) => `<w:${side} w:val="single" w:sz="5" w:color="C5D1D8"/>`).join('');
  const grid = widths.map((width) => `<w:gridCol w:w="${width}"/>`).join('');
  const padding = '<w:tblCellMar><w:top w:w="72" w:type="dxa"/><w:left w:w="100" w:type="dxa"/><w:bottom w:w="72" w:type="dxa"/><w:right w:w="100" w:type="dxa"/></w:tblCellMar>';
  const outline = `<w:tblPr><w:tblW w:w="${insideWidth}" w:type="dxa"/><w:tblBorders>${borders}</w:tblBorders><w:tblLayout w:type="fixed"/>${padding}</w:tblPr>`;
  const content = [header, ...rows].map((row, index) => {
    const heading = index === 0;
    const rowProperties = heading ? '<w:trPr><w:tblHeader/></w:trPr>' : '';
    const shade = heading ? '<w:shd w:val="clear" w:fill="E9F2F5"/>' : '';
    const cells = row.map((text, col) => `<w:tc><w:tcPr><w:tcW w:w="${widths[col]}" w:type="dxa"/>${shade}</w:tcPr>${paragraph(text, { style: 'TableText', bold: heading })}</w:tc>`).join('');
    return `<w:tr>${rowProperties}${cells}</w:tr>`;
  }).join('');
  return `<w:tbl>${outline}<w:tblGrid>${grid}</w:tblGrid>${content}</w:tbl>`;
}

function makeDocument(record) {
  const sections = [paragraph('正式會議紀錄', { style: 'Meta' }), paragraph(record.title, { style: 'Title' })];
  sections.push(
    paragraph(`會議日期 ${record.date}　｜　第 ${record.version} 版`, { style: 'Meta' }),
    paragraph(`主持人 ${record.host}　｜　紀錄者 ${record.recorder}`, { style: 'Meta' }),
    paragraph(`定稿 ${localDateTime.format(new Date(record.at))}　｜　${record.finalizer}`, { style: 'Meta' }),
  );
  for (const block of record.blocks) {
    if (block.type === 'table') {
      if (block.caption) sections.push(paragraph(block.caption, { style: 'Caption' }));
      sections.push(table(block.cells));
    } else {
      sections.push(paragraph(block.text, { style: block.type === 'heading' ? 'Heading1' : '' }));
    }
  }
  if (record.tracking.length) {
    sections.push(paragraph('定稿追蹤事項', { style: 'Heading1' }));
    sections.push(table([['編號', '事項', '負責人', '期限'], ...record.tracking], [1500, 4578, 2300, 1700]));
  }
  sections.push(paragraph('定稿確認紀錄', { style: 'Heading1' }));
  sections.push(paragraph(`確認截止 ${localDateTime.format(new Date(record.deadline))}（台北時間）`, { style: 'Meta' }));
  sections.push(table([['確認者', '結果'], ...record.approvals], [5500, 4578]));
  const page = '<w:sectPr><w:footerReference w:type="default" r:id="footer"/><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="900" w:right="914" w:bottom="900" w:left="914" w:header="400" w:footer="420" w:gutter="0"/></w:sectPr>';
  return `${xmlDeclaration}<w:document xmlns:w="${word}" xmlns:r="${officeRels}"><w:body>${sections.join('')}${page}</w:body></w:document>`;
}

const types = `${xmlDeclaration}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
<Override PartName="/word/footer1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/>
</Types>`;
const relationships = `${xmlDeclaration}<Relationships xmlns="${packageRels}"><Relationship Id="document" Type="${officeRels}/officeDocument" Target="word/document.xml"/></Relationships>`;
const documentRelationships = `${xmlDeclaration}<Relationships xmlns="${packageRels}">
<Relationship Id="styles" Type="${officeRels}/styles" Target="styles.xml"/>
<Relationship Id="footer" Type="${officeRels}/footer" Target="footer1.xml"/>
</Relationships>`;
const footer = `${xmlDeclaration}<w:ftr xmlns:w="${word}"><w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:r><w:t>第 </w:t></w:r><w:fldSimple w:instr="PAGE"><w:r><w:t>1</w:t></w:r></w:fldSimple><w:r><w:t xml:space="preserve"> 頁</w:t></w:r></w:p></w:ftr>`;
const styles = `${xmlDeclaration}<w:styles xmlns:w="${word}">
<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:eastAsia="Microsoft JhengHei"/><w:sz w:val="21"/><w:lang w:val="zh-TW" w:eastAsia="zh-TW"/></w:rPr></w:rPrDefault>
<w:pPrDefault><w:pPr><w:spacing w:after="100" w:line="300" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>
<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>
<w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:basedOn w:val="Normal"/><w:pPr><w:keepNext/><w:spacing w:after="180"/></w:pPr><w:rPr><w:b/><w:color w:val="172638"/><w:sz w:val="40"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:pPr><w:keepNext/><w:spacing w:before="220" w:after="85"/><w:outlineLvl w:val="0"/></w:pPr><w:rPr><w:b/><w:sz w:val="27"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Meta"><w:name w:val="Metadata"/><w:basedOn w:val="Normal"/><w:pPr><w:spacing w:after="55"/></w:pPr><w:rPr><w:color w:val="49596A"/><w:sz w:val="19"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Caption"><w:name w:val="Caption"/><w:basedOn w:val="Normal"/><w:pPr><w:keepNext/><w:spacing w:before="140" w:after="60"/></w:pPr><w:rPr><w:b/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="TableText"><w:name w:val="Table text"/><w:basedOn w:val="Normal"/><w:pPr><w:spacing w:after="0" w:line="260" w:lineRule="auto"/></w:pPr><w:rPr><w:sz w:val="19"/></w:rPr></w:style>
</w:styles>`;

const checksums = Uint32Array.from({ length: 256 }, (_, index) => {
  let value = index;
  for (let bit = 0; bit < 8; bit += 1) value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
  return value;
});

// The Open Packaging Convention package is a ZIP of explicitly named XML parts.
function zip(parts) {
  const bodies = [];
  const directory = [];
  let offset = 0;
  for (const [path, text] of Object.entries(parts)) {
    const name = Buffer.from(path);
    const payload = Buffer.from(text);
    const compressed = deflateRawSync(payload);
    let checksum = 0xffffffff;
    for (const byte of payload) checksum = checksums[(checksum ^ byte) & 0xff] ^ (checksum >>> 8);
    checksum = (checksum ^ 0xffffffff) >>> 0;

    const header = Buffer.alloc(30);
    header.writeUInt32LE(0x04034b50, 0);
    header.writeUInt16LE(20, 4);
    header.writeUInt16LE(8, 8);
    header.writeUInt16LE(33, 12); // DOS date 1980-01-01, deterministic across repeated downloads.
    header.writeUInt32LE(checksum, 14);
    header.writeUInt32LE(compressed.length, 18);
    header.writeUInt32LE(payload.length, 22);
    header.writeUInt16LE(name.length, 26);

    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE(20, 4);
    header.copy(entry, 6, 4, 30);
    entry.writeUInt32LE(offset, 42);
    bodies.push(header, name, compressed);
    directory.push(entry, name);
    offset += header.length + name.length + compressed.length;
  }
  const central = Buffer.concat(directory);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(directory.length / 2, 8);
  end.writeUInt16LE(directory.length / 2, 10);
  end.writeUInt32LE(central.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...bodies, central, end]);
}

export function meetingDocx(record) {
  return zip({
    '[Content_Types].xml': types,
    '_rels/.rels': relationships,
    'word/_rels/document.xml.rels': documentRelationships,
    'word/document.xml': makeDocument(record),
    'word/styles.xml': styles,
    'word/footer1.xml': footer,
  });
}
