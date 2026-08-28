// Local mock of the MPHC portal for development/testing when mphc.gov.in is unreachable.
const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = process.env.MOCK_PORT || 4100;
const PORTAL_HTML = fs.readFileSync(path.join(__dirname, '..', 'test', 'fixtures', 'portal-case-status.html'), 'utf-8');

function mockSearchResult() {
  return `<table width="100%" border="0">
  <tr>
    <td>Total Number of Cases : 1</td>
  </tr>
  <tr>
    <td><a class="casedclass" id="11_1234_2026_987654" href="#">WP/1234/2026</a></td>
    <td>PETITIONER NAME</td>
    <td>VERSUS</td>
    <td>RESPONDENT NAME</td>
  </tr>
</table>`;
}

function mockDetail() {
  return `<!DOCTYPE html><html><head><title>Case Details</title></head><body>
<table width="100%"><tr><td><b>CASE DETAILS</b></td></tr></table>
<div id="dhtmlgoodies_tabView2">
  <div id="tabViewdhtmlgoodies_tabView2_0">
    <table class="case_details"><tr><th>Case No.</th><td>WP/1234/2026</td></tr>
    <tr><th>Petitioner</th><td>Petitioner Name</td></tr>
    <tr><th>Respondent</th><td>Respondent Name</td></tr>
    <tr><th>Bench</th><td>Principal Seat Jabalpur</td></tr></table>
  </div>
  <div id="tabViewdhtmlgoodies_tabView2_1">
    <table class="earlier"><tr><th>Earlier No.</th><td>CMP/999/2020</td></tr></table>
  </div>
  <div id="tabViewdhtmlgoodies_tabView2_2">
    <table class="connected"><tr><th>Case Type</th><th>Case No</th><th>Year</th><th>Status</th></tr>
    <tr><td>WP</td><td>5678</td><td>2026</td><td>Pending</td></tr></table>
  </div>
  <div id="tabViewdhtmlgoodies_tabView2_3">
    <table class="listing"><tr><th>Next Hearing</th><th>Court</th><th>Status</th></tr>
    <tr><td>05/09/2026</td><td>Court No. 1</td><td>For hearing</td></tr></table>
  </div>
  <div id="tabViewdhtmlgoodies_tabView2_4">
    <table class="ia"><tr><th>I.A. No.</th><th>Filed On</th><th>Status</th></tr>
    <tr><td>I.A. No. 1/2026</td><td>10/01/2026</td><td>Pending</td></tr></table>
  </div>
  <div id="tabViewdhtmlgoodies_tabView2_5">
    <table class="documents"><tr><th>Document</th><th>Action</th></tr>
    <tr><td>Order Sheet</td><td><a href="/php/hc/casestatus/download.php?doc=order123.pdf">Download</a></td></tr></table>
  </div>
  <div id="tabViewdhtmlgoodies_tabView2_6">
    <table class="notice"><tr><th>Notice No.</th><th>Date</th></tr><tr><td>N/1</td><td>01/02/2026</td></tr></table>
  </div>
  <div id="tabViewdhtmlgoodies_tabView2_7">
    <table class="regnotice"><tr><th>Registry Notice</th><th>Date</th></tr><tr><td>RN/2</td><td>02/02/2026</td></tr></table>
  </div>
  <div id="tabViewdhtmlgoodies_tabView2_8">
    <table class="ordnotice"><tr><th>Ordinary Notice</th><th>Date</th></tr><tr><td>ON/3</td><td>03/02/2026</td></tr></table>
  </div>
  <div id="tabViewdhtmlgoodies_tabView2_9">
    <table class="defaults"><tr><th>Default</th><th>Date</th></tr><tr><td>D/1</td><td>04/02/2026</td></tr></table>
  </div>
  <div id="tabViewdhtmlgoodies_tabView2_10">
    <table class="judgement"><tr><th>Judgement Dt.</th><th>Order No.</th></tr>
    <tr><td>15/08/2026</td><td><a href="/judgements/J1234.pdf">Judgement PDF</a></td></tr></table>
  </div>
  <div id="tabViewdhtmlgoodies_tabView2_11">
    <table class="adjustment"><tr><th>Adjustment</th><th>Amount</th></tr><tr><td>Fine adjusted</td><td>Rs. 500</td></tr></table>
  </div>
  <div id="tabViewdhtmlgoodies_tabView2_12">
    <table class="memo"><tr><th>Memo Dt.</th><th>Memo</th></tr><tr><td>20/08/2026</td><td>Mention memo filed</td></tr></table>
  </div>
</div>
<script type="text/javascript">initTabs('dhtmlgoodies_tabView2', Array('Case Details', 'Earlier Court Details', 'Connected Matters', 'Listing Dates', 'I.A.', 'Documents', 'Notice', 'Registry Notice', 'Ordinary Notice', 'Defaults', 'Judgement/Orders', 'Adjustments', 'Mention Memo'), 0, '100%', '100%');</script>
</body></html>`;
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`);
  console.log('MOCK', req.method, url.pathname);
  if (url.pathname === '/case-status') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(PORTAL_HTML);
  } else if (url.pathname === '/captcha_new/captcha.php') {
    res.writeHead(200, { 'Content-Type': 'image/png' });
    res.end(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64'));
  } else if (url.pathname === '/php/hc/casestatus/casestatus_pro.php' && req.method === 'GET') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(mockDetail());
  } else if (url.pathname === '/php/hc/casestatus/casestatus_pro.php' && req.method === 'POST') {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      if (body.includes('txtno=1234')) res.end(mockSearchResult());
      else res.end('<h2>Record Not Found</h2>');
    });
  } else {
    res.writeHead(404);
    res.end('not found');
  }
});

server.listen(PORT, () => console.log('Mock MPHC portal on http://localhost:' + PORT));
