// Clean exports: Word document and editable PowerPoint. Libraries are passed in so the same code runs in the browser and in tests.
const KIND = { guideline: 'Guidelines and recommendations', regulatory: 'Regulatory', trial: 'Clinical trials', study: 'Studies and publications' };
const ORDER = ['guideline', 'regulatory', 'trial', 'study'];
const today = () => new Date().toISOString().slice(0, 10);
const note = (a) => { const m = (a || '').match(/^\[Verified:[^\n]*\]\n?/); return { verified: m ? m[0].replace(/^\[|\]\n?$/g, '').replace(/ Context:.*$/s, '') : '', text: (a || '').replace(/^\[Verified:[^\n]*\]\n?/, '').trim() }; };
const sentences = (t, n) => (t || '').replace(/\s+/g, ' ').split(/(?<=[.!?])\s+/).filter((x) => x.length > 20).slice(0, n);
const refLine = (r) => `${r.journal || ''}${r.pub_date ? ', ' + r.pub_date : ''}${r.pmid ? '. PMID ' + r.pmid : ''}${r.doi ? '. DOI ' + r.doi : ''}`.replace(/^, /, '');
export function pick(items, selected) {
  if (selected.length) return selected;
  const out = []; for (const k of ORDER) out.push(...items.filter((r) => r.kind === k).slice(0, 12)); return out;
}
export function buildDocx(docx, d, items) {
  const { Document, Paragraph, TextRun, HeadingLevel, ExternalHyperlink, AlignmentType, BorderStyle, Footer, PageNumber } = docx;
  const navy = '10203F', grey = '5B6785', blue = '2F5FD0';
  const kids = [];
  kids.push(new Paragraph({ spacing: { after: 60 }, children: [new TextRun({ text: 'OTHMAN EVIDENCE RADAR', bold: true, size: 18, color: blue, characterSpacing: 40 })] }));
  kids.push(new Paragraph({ spacing: { after: 80 }, children: [new TextRun({ text: d.label, bold: true, size: 52, color: navy })] }));
  kids.push(new Paragraph({ spacing: { after: 200 }, border: { bottom: { style: BorderStyle.SINGLE, size: 8, color: blue, space: 6 } }, children: [new TextRun({ text: `Evidence summary · ${d.kind === 'area' ? 'Therapy area' : 'Drug'} · Prepared ${today()}`, size: 22, color: grey })] }));
  const cnt = ORDER.map((k) => [k, items.filter((r) => r.kind === k).length]).filter((x) => x[1]);
  if (d.total && d.total > items.length) kids.push(new Paragraph({ spacing: { after: 120 }, children: [new TextRun({ text: `This file shows ${items.length} of the ${d.total} items stored for this topic (the most recent per section, or the ones you ticked). Tick items in the app to choose your own.`, italics: true, size: 20, color: grey })] }));
  kids.push(new Paragraph({ spacing: { after: 160 }, children: [new TextRun({ text: 'In this summary: ', bold: true, size: 22, color: navy }), new TextRun({ text: cnt.map(([k, n]) => `${n} ${KIND[k].toLowerCase()}`).join(', ') + '.', size: 22 })] }));
  kids.push(new Paragraph({ spacing: { after: 240 }, children: [new TextRun({ text: 'Abstract extracts as published, with links to the source. This is a monitoring summary, not a medical interpretation.', italics: true, size: 20, color: grey })] }));
  for (const k of ORDER) {
    const rs = items.filter((r) => r.kind === k); if (!rs.length) continue;
    kids.push(new Paragraph({ heading: HeadingLevel.HEADING_1, spacing: { before: 320, after: 140 }, children: [new TextRun({ text: KIND[k], bold: true, size: 32, color: navy })] }));
    rs.forEach((r, i) => {
      const n = note(r.abstract);
      kids.push(new Paragraph({ keepNext: true, spacing: { before: 200, after: 40 }, children: [new TextRun({ text: `${i + 1}. `, bold: true, size: 24, color: blue }), new ExternalHyperlink({ link: r.url || 'https://europepmc.org', children: [new TextRun({ text: r.title || '(untitled)', bold: true, size: 24, color: navy, underline: {} })] })] }));
      kids.push(new Paragraph({ keepNext: true, spacing: { after: 60 }, children: [new TextRun({ text: [r.study_type, r.pub_date, r.journal, r.status && 'Status: ' + r.status].filter(Boolean).join('  ·  '), size: 19, color: grey })] }));
      if (n.verified) kids.push(new Paragraph({ spacing: { after: 60 }, children: [new TextRun({ text: n.verified, italics: true, size: 19, color: '157A3C' })] }));
      kids.push(new Paragraph({ spacing: { after: 60 }, children: [new TextRun({ text: n.text ? n.text.slice(0, 900) + (n.text.length > 900 ? '…' : '') : 'No abstract stored. Open the source link.', size: 21 })] }));
      kids.push(new Paragraph({ spacing: { after: 100 }, children: [new TextRun({ text: 'Source: ', size: 19, color: grey }), new ExternalHyperlink({ link: r.url || 'https://europepmc.org', children: [new TextRun({ text: r.url || '', size: 19, color: blue, underline: {} })] }), ...(r.pdf_url ? [new TextRun({ text: '   Open-access PDF: ', size: 19, color: grey }), new ExternalHyperlink({ link: r.pdf_url, children: [new TextRun({ text: 'download', size: 19, color: blue, underline: {} })] })] : [])] }));
    });
  }
  kids.push(new Paragraph({ heading: HeadingLevel.HEADING_1, spacing: { before: 400, after: 140 }, children: [new TextRun({ text: 'References', bold: true, size: 32, color: navy })] }));
  items.forEach((r, i) => kids.push(new Paragraph({ spacing: { after: 80 }, children: [new TextRun({ text: `${i + 1}. ${r.title} ${refLine(r)}`, size: 19 })] })));
  return new Document({ creator: 'Othman Evidence Radar', title: `${d.label} evidence summary`, styles: { default: { document: { run: { font: 'Calibri', size: 21 } } } },
    sections: [{ properties: { page: { margin: { top: 1000, bottom: 1000, left: 1100, right: 1100 } } }, footers: { default: new Footer({ children: [new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ text: `${d.label} · Othman Evidence Radar · page `, size: 16, color: grey }), new TextRun({ children: [PageNumber.CURRENT], size: 16, color: grey })] })] }) }, children: kids }] });
}
export function buildPptx(p, d, items) {
  const navy = '10203F', grey = '5B6785', blue = '2F5FD0', tag = { guideline: '157A3C', regulatory: '9A6200', trial: '6B3FA0', study: '2F5FD0' };
  p.layout = 'LAYOUT_WIDE'; p.title = `${d.label} evidence update`; p.author = 'Othman Evidence Radar';
  p.defineSlideMaster({ title: 'BODY', background: { color: 'FFFFFF' }, objects: [{ rect: { x: 0, y: 0, w: 13.33, h: 0.12, fill: { color: navy } } }, { text: { text: `${d.label}  ·  Othman Evidence Radar`, options: { x: 0.6, y: 7.05, w: 9, h: 0.3, fontSize: 10, color: grey } } }], slideNumber: { x: 12.3, y: 7.05, fontSize: 10, color: grey } });
  const s0 = p.addSlide(); s0.background = { color: navy };
  s0.addText('OTHMAN EVIDENCE RADAR', { x: 0.8, y: 1.6, w: 11, h: 0.4, fontSize: 14, bold: true, color: '7FA6FF', charSpacing: 4 });
  s0.addText(d.label, { x: 0.8, y: 2.2, w: 11.7, h: 1.4, fontSize: 48, bold: true, color: 'FFFFFF', fit: 'shrink' });
  s0.addText(`Evidence update · ${today()}`, { x: 0.8, y: 3.7, w: 11, h: 0.5, fontSize: 20, color: 'AEBBDD' });
  const ov = p.addSlide({ masterName: 'BODY' }); ov.addText('Overview', { x: 0.6, y: 0.4, w: 12, h: 0.7, fontSize: 30, bold: true, color: navy });
  const cnt = ORDER.map((k) => [k, items.filter((r) => r.kind === k).length]).filter((x) => x[1]);
  cnt.forEach(([k, n], i) => { const x = 0.6 + i * 3.1; ov.addShape('roundRect', { x, y: 1.5, w: 2.9, h: 1.6, fill: { color: 'F3F5FB' }, line: { color: 'DDE3F3' }, rectRadius: 0.1 }); ov.addText(String(n), { x, y: 1.6, w: 2.9, h: 0.9, fontSize: 40, bold: true, color: tag[k], align: 'center' }); ov.addText(KIND[k], { x, y: 2.5, w: 2.9, h: 0.5, fontSize: 13, color: grey, align: 'center' }); });
  ov.addText(items.slice(0, 6).map((r) => ({ text: r.title, options: { bullet: true, breakLine: true } })), { x: 0.6, y: 3.5, w: 12, h: 3.3, fontSize: 14, color: '1B2540', valign: 'top', fit: 'shrink' });
  items.forEach((r) => {
    const s = p.addSlide({ masterName: 'BODY' }); const n = note(r.abstract);
    s.addText(KIND[r.kind] ? KIND[r.kind].split(' ')[0].toUpperCase() : r.kind.toUpperCase(), { x: 0.6, y: 0.35, w: 2.2, h: 0.35, fontSize: 11, bold: true, color: 'FFFFFF', fill: { color: tag[r.kind] || blue }, align: 'center' });
    s.addText(r.title, { x: 0.6, y: 0.85, w: 12.1, h: 1.2, fontSize: 24, bold: true, color: navy, valign: 'top', fit: 'shrink' });
    s.addText([r.study_type, r.pub_date, r.journal, r.status && 'Status: ' + r.status].filter(Boolean).join('   ·   '), { x: 0.6, y: 2.1, w: 12.1, h: 0.4, fontSize: 13, color: grey });
    const pts = sentences(n.text, 5); s.addText(pts.length ? pts.map((t) => ({ text: t.length > 260 ? t.slice(0, 257) + '…' : t, options: { bullet: true, breakLine: true, paraSpaceAfter: 6 } })) : 'No abstract stored. See the source link.', { x: 0.6, y: 2.7, w: 12.1, h: 3.4, fontSize: 15, color: '1B2540', valign: 'top', fit: 'shrink' });
    s.addText([{ text: 'Source: ', options: { color: grey } }, { text: r.url || '', options: { hyperlink: { url: r.url || 'https://europepmc.org' }, color: blue, underline: true } }], { x: 0.6, y: 6.3, w: 12.1, h: 0.35, fontSize: 11 });
    s.addText(refLine(r), { x: 0.6, y: 6.62, w: 12.1, h: 0.35, fontSize: 10, color: grey });
  });
  return p;
}
