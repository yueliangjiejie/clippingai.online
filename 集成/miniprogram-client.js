/* 由线上小程序管线引入；无签名密钥，无前端自选用户身份。 */
function createClient({ baseUrl, getAccessToken, wxApi = wx }) {
  const base = baseUrl.replace(/\/+$/, '');
  if (!/^https:\/\/[^?#]+$/.test(base) && !/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(base)) {
    throw new Error('服务地址必须是 HTTPS；本机联调可用 localhost');
  }
  const pathFor = (id) => {
    if (!/^[a-f0-9]{32}$/.test(id)) throw new Error('无效批次 ID');
    return `/batches/${id}`;
  };
  async function headers() {
    const token = await getAccessToken();
    if (!token) throw new Error('请先通过可信网关登录并获取访问凭证');
    return { Authorization: `Bearer ${token}` };
  }
  function decoded(response, parseString) {
    let data = response.data;
    if (parseString) {
      try { data = JSON.parse(data); }
      catch (_) { throw new Error(`服务返回非 JSON 内容（HTTP ${response.statusCode}）`); }
    }
    if (response.statusCode < 200 || response.statusCode >= 300) {
      const error = new Error(typeof data.detail === 'string' ? data.detail : `请求失败（HTTP ${response.statusCode}）`);
      error.statusCode = response.statusCode;
      error.detail = data.detail;
      throw error;
    }
    return data;
  }
  async function request(path, method = 'GET', data) {
    const header = await headers();
    return new Promise((resolve, reject) => wxApi.request({
      url: base + path, method, data, header: { ...header, 'content-type': 'application/json' },
      success: (response) => { try { resolve(decoded(response, false)); } catch (error) { reject(error); } },
      fail: reject
    }));
  }
  return {
    getTemplates: () => request('/templates'),
    createSession: (brief) => request('/batches/sessions', 'POST', brief),
    getBatch: (id) => request(pathFor(id)),
    completeSession: (id) => request(pathFor(id) + '/complete', 'POST'),
    async uploadMaterial(id, { filePath, uploadId, onProgress }) {
      const path = pathFor(id) + '/materials';
      if (typeof uploadId !== 'string' || !/^[A-Za-z0-9_-]{1,100}$/.test(uploadId)) throw new Error('每个素材需持久保存稳定的 uploadId');
      const header = await headers();
      return new Promise((resolve, reject) => {
        const task = wxApi.uploadFile({
          url: base + path, filePath, name: 'file', header, formData: { upload_id: uploadId },
          success: (response) => { try { resolve(decoded(response, true)); } catch (error) { reject(error); } },
          fail: reject
        });
        if (onProgress) task.onProgressUpdate(onProgress);
      });
    },
    // 方案仍由用户核对；这些方法不会自动确认或启动渲染。
    diagnose: (id, materialId, assessment) => request(pathFor(id) + `/materials/${encodeURIComponent(materialId)}/diagnosis`, 'POST', assessment),
    confirmPlan: (id, plan) => request(pathFor(id) + '/render', 'POST', plan),
    reviewOutput: (id, hook, review) => request(pathFor(id) + `/outputs/${encodeURIComponent(hook)}/review`, 'POST', review),
    async downloadOutput(id, hook) {
      const path = pathFor(id) + `/outputs/${encodeURIComponent(hook)}`;
      const header = await headers();
      return new Promise((resolve, reject) => wxApi.downloadFile({
        url: base + path, header,
        success: (response) => response.statusCode === 200 ? resolve(response.tempFilePath) : reject(new Error(`成片下载失败（HTTP ${response.statusCode}）`)),
        fail: reject
      }));
    }
  };
}

module.exports = { createClient };
