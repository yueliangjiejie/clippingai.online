// wx 平台边界的契约测试；不代表微信真机验收。
const assert = require('node:assert/strict');
const { createClient } = require('../集成/miniprogram-client');

async function main() {
  const calls = [];
  let response = { statusCode: 201, data: { id: 'a'.repeat(32) } };
  const wxApi = {
    request(options) { calls.push(options); options.success(response); },
    uploadFile(options) { calls.push(options); options.success(response); return { onProgressUpdate() {} }; },
    downloadFile(options) { calls.push(options); options.success(response); }
  };
  const client = createClient({ baseUrl: 'https://api.example.test/', getAccessToken: async () => 'test-credential', wxApi });
  const id = (await client.createSession({ expected_files: 2 })).id;
  assert.equal(calls[0].header.Authorization, 'Bearer test-credential');
  assert.equal(calls[0].data.expected_files, 2);
  response = { statusCode: 201, data: JSON.stringify({ material: { id: 'm1' }, reused: true }) };
  const file = { filePath: '/tmp/test.mp4', uploadId: 'stable-file-1' };
  assert.equal((await client.uploadMaterial(id, file)).material.id, 'm1');
  await client.uploadMaterial(id, file);
  assert.equal(calls[1].name, 'file');
  assert.equal(calls[1].formData.upload_id, calls[2].formData.upload_id);
  assert.equal(calls[1].url, `https://api.example.test/batches/${id}/materials`);
  response = { statusCode: 409, data: JSON.stringify({ detail: '同一 upload_id 不可替换为不同文件' }) };
  await assert.rejects(client.uploadMaterial(id, file), error => error.statusCode === 409);
  response = { statusCode: 502, data: '<html>gateway error</html>' };
  await assert.rejects(client.uploadMaterial(id, file), /非 JSON/);
  response = { statusCode: 401, data: { detail: '访问凭证无效或已过期' } };
  await assert.rejects(client.getBatch(id), error => error.statusCode === 401);
  response = { statusCode: 200, tempFilePath: '/tmp/actual-output.mp4' };
  assert.equal(await client.downloadOutput(id, 'scene'), '/tmp/actual-output.mp4');
  response = { statusCode: 409 };
  await assert.rejects(client.downloadOutput(id, 'scene'), /409/);
  assert.throws(() => createClient({ baseUrl: 'http://public.example.test', wxApi }), /HTTPS/);
  console.log('PASS: wx single-file contract, credential headers, stable retry IDs, errors and real output path');
}
main().catch(error => { console.error(error); process.exitCode = 1; });
