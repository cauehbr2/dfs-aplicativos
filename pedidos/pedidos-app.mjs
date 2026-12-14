import fs from 'fs';
import http from 'http';
import https from 'https';
import path from 'path';
import { fileURLToPath } from 'url';

const codeDir = path.dirname(fileURLToPath(import.meta.url));
const installDir = process.env.DFS_INSTALL_DIR || codeDir;
const dataDir = process.env.DFS_DATA_DIR || path.join(installDir, 'dados');
// Cada app (Fila / Registro / etc.) guarda a própria sessão — não compartilham a mesma conta.
const sessionNameRaw = String(process.env.DFS_SESSION_NAME || 'painel-sessao.json').trim();
const sessionName = /^[a-zA-Z0-9._-]+$/.test(sessionNameRaw) ? sessionNameRaw : 'painel-sessao.json';
const sessionFile = path.join(dataDir, sessionName);
const alertFile = path.join(dataDir, 'fila-alerta.json');
const queueStateFile = path.join(dataDir, 'fila-estado-cache.json');
const queuePendingFile = path.join(dataDir, 'fila-pendente.json');
const openFilaFile = path.join(dataDir, 'fila-abrir.json');
const filaHtmlFile = [
  path.join(installDir, 'fila.html'),
  path.join(codeDir, 'fila.html'),
].find((file) => fs.existsSync(file)) || path.join(installDir, 'fila.html');
const registroHtmlFile = [
  path.join(installDir, 'registro.html'),
  path.join(codeDir, 'registro.html'),
  path.join(installDir, 'registro.ui'),
  path.join(codeDir, 'registro.ui'),
].find((file) => fs.existsSync(file)) || path.join(installDir, 'registro.html');
const registroLoginHtmlFile = [
  path.join(installDir, 'registro-login.html'),
  path.join(codeDir, 'registro-login.html'),
  path.join(installDir, 'registro-login.ui'),
  path.join(codeDir, 'registro-login.ui'),
].find((file) => fs.existsSync(file)) || path.join(installDir, 'registro-login.html');
const registroLinkHtmlFile = [
  path.join(installDir, 'registro-link.html'),
  path.join(codeDir, 'registro-link.html'),
  path.join(installDir, 'registro-link.ui'),
  path.join(codeDir, 'registro-link.ui'),
].find((file) => fs.existsSync(file)) || path.join(installDir, 'registro-link.html');
const pedidosLoginHtmlFile = [
  path.join(installDir, 'pedidos-login.html'),
  path.join(codeDir, 'pedidos-login.html'),
  path.join(installDir, 'pedidos-login.ui'),
  path.join(codeDir, 'pedidos-login.ui'),
].find((file) => fs.existsSync(file)) || path.join(installDir, 'pedidos-login.html');
const pedidosLinkHtmlFile = [
  path.join(installDir, 'pedidos-link.html'),
  path.join(codeDir, 'pedidos-link.html'),
  path.join(installDir, 'pedidos-link.ui'),
  path.join(codeDir, 'pedidos-link.ui'),
].find((file) => fs.existsSync(file)) || path.join(installDir, 'pedidos-link.html');
const calcHtmlFile = [
  path.join(installDir, 'calc.html'),
  path.join(codeDir, 'calc.html'),
  path.join(installDir, 'calc.ui'),
  path.join(codeDir, 'calc.ui'),
].find((file) => fs.existsSync(file)) || path.join(installDir, 'calc.html');
const siteFile = path.join(dataDir, 'painel-site.json');
const htmlFile = [
  path.join(codeDir, 'pedidos.html'),
  path.join(installDir, 'pedidos.html'),
  path.join(codeDir, 'pedidos.ui'),
  path.join(installDir, 'pedidos.ui'),
].find((file) => fs.existsSync(file));

function readSite() {
  try { return JSON.parse(fs.readFileSync(siteFile, 'utf8')); } catch (e) { return {}; }
}
function readOrigin() {
  try {
    const url = new URL(String(readSite().origin || ''));
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return '';
    return url.origin;
  } catch (e) {
    return '';
  }
}
function machineId() {
  const fromEnv = String(process.env.DFS_MACHINE_ID || '').trim();
  if (fromEnv) return fromEnv;
  try { return String(fs.readFileSync(path.join(dataDir, 'pc-id.txt'), 'utf8') || '').trim(); }
  catch (e) { return ''; }
}
function readSession() {
  try {
    const session = JSON.parse(fs.readFileSync(sessionFile, 'utf8'));
    if (!session || !session.token) return null;
    const mid = machineId();
    if (mid && session.machineId && session.machineId !== mid) return null;
    return session;
  } catch (e) {
    return null;
  }
}
function writeSession(session) {
  const mid = machineId();
  const next = { ...(session || {}) };
  if (mid) next.machineId = mid;
  fs.mkdirSync(dataDir, { recursive: true });
  fs.writeFileSync(sessionFile, JSON.stringify(next));
}
function companySlug(value) {
  const text = String(value || '').trim();
  if (!text) return '';
  const match = text.match(/login\/([^/?#\s]+)/i);
  if (match) return decodeURIComponent(match[1]);
  if (/^https?:\/\//i.test(text)) {
    try {
      const parts = new URL(text).pathname.split('/').filter(Boolean);
      const last = parts[parts.length - 1] || '';
      return last === 'login' ? '' : last;
    } catch (e) { return ''; }
  }
  return text.replace(/^\/+|\/+$/g, '').toLowerCase();
}
function rowsOfAuth(result) {
  const json = (result && result.json) || {};
  const docs = Array.isArray(json.docs) ? json.docs : [];
  return docs.map((doc) => {
    const data = doc && doc.data && typeof doc.data === 'object' ? doc.data : (doc || {});
    return Object.assign({ id: doc && doc.id }, data);
  });
}
async function adoptPanelToken(token) {
  const me = await panelRequest('auth/me', { dfs_token: token });
  const json = me.json || {};
  const profile = json.profile || {};
  const auth = json.auth || {};
  if (me.status >= 400 || !(auth.uid || profile.id)) {
    throw new Error(json.message || 'A sessão do painel não valeu.');
  }
  const links = Array.isArray(profile.companyLinks) ? profile.companyLinks : [];
  const link = links.find((item) => item && item.companyId && item.companyId === profile.companyId) || links[0] || null;
  let companyId = String(profile.companyId || (link && link.companyId) || '').trim();
  let companyName = (link && (link.companyName || link.name)) || profile.companyName || '';
  const slug = companySlug(String((readSite().link || readSite().companySlug || '')).trim());
  if (slug) {
    try {
      const companyRes = await panelRequest('query', {
        collection: 'companies',
        filters: [{ field: 'loginSlug', op: '==', value: slug }],
        limit: 1,
        dfs_token: token,
      });
      let company = rowsOfAuth(companyRes)[0];
      if (!company) {
        const all = await panelRequest('query', { collection: 'companies', limit: 0, dfs_token: token });
        company = rowsOfAuth(all).find((item) => companySlug(item.loginSlug || '') === slug) || null;
      }
      if (company && company.id) {
        companyId = String(company.id);
        companyName = String(company.name || company.nome || companyName);
      }
    } catch (e) { /* mantém a empresa do perfil */ }
  }
  const permissions = Array.isArray(profile.permissions) ? profile.permissions.slice() : [];
  // Cargo e módulos efetivos vêm do vínculo da empresa (igual AuthContext do site).
  writeSession(applyCompanyContext({
    token,
    userId: auth.uid || profile.id || '',
    name: auth.displayName || profile.name || '',
    email: auth.email || profile.email || '',
    role: profile.role || (link && link.role) || '',
    permissions: (link && Array.isArray(link.permissions)) ? link.permissions.slice() : permissions,
    companyLinks: links,
    companyId,
    companyName,
    companySlug: slug,
  }, companyId));
  return readSession();
}
function panelRequest(apiPath, payload) {
  const origin = readOrigin();
  if (!origin) return Promise.reject(new Error('Sem site da empresa.'));
  const token = payload && payload.dfs_token ? String(payload.dfs_token) : '';
  const jsonStr = JSON.stringify(payload || {});
  // Prints em dataUrl estouram form-urlencoded (HostGator corta). JSON no body aguenta.
  // Sempre JSON: form-urlencoded + dfs_json falhava em alguns logins de empresa (faixas/Pix vinham vazios).
  return new Promise((resolve, reject) => {
    const url = new URL('/wp-admin/admin-ajax.php', origin);
    url.searchParams.set('action', 'dfs');
    url.searchParams.set('path', String(apiPath || ''));
    if (token) url.searchParams.set('dfs_token', token);
    const data = jsonStr;
    const headers = {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Length': Buffer.byteLength(data),
    };
    if (token) {
      headers.Authorization = 'Bearer ' + token;
      headers['X-DFS-Token'] = token;
    }
    const transport = url.protocol === 'http:' ? http : https;
    const req = transport.request(url, {
      method: 'POST',
      headers,
      timeout: 90000,
    }, (response) => {
      const chunks = [];
      response.on('data', (chunk) => chunks.push(chunk));
      response.on('end', () => {
        // HostGator/PHP às vezes manda BOM no JSON — sem tirar, o parse falha e a sessão “não vale”.
        const text = Buffer.concat(chunks).toString('utf8').replace(/^\uFEFF/, '').trim();
        let json = null;
        try { json = JSON.parse(text); } catch (e) { json = {}; }
        resolve({ status: response.statusCode || 500, json });
      });
    });
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', reject);
    req.end(data);
  });
}
function rowsOf(result) {
  const json = (result && result.json) || {};
  let docs = json.docs;
  if (!Array.isArray(docs) && json.data && Array.isArray(json.data.docs)) docs = json.data.docs;
  if (!Array.isArray(docs) && Array.isArray(json.data)) docs = json.data;
  if (!Array.isArray(docs)) return [];
  return docs.map((doc) => {
    if (!doc || typeof doc !== 'object') return null;
    const data = doc.data && typeof doc.data === 'object' ? doc.data : doc;
    return { id: doc.id || data.id || '', ...data };
  }).filter(Boolean);
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => {
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')); }
      catch (err) { reject(err); }
    });
    req.on('error', reject);
  });
}
function localRequest(port, method, urlPath, payload) {
  const data = payload ? JSON.stringify(payload) : '';
  return new Promise((resolve) => {
    const req = http.request({
      hostname: '127.0.0.1',
      port,
      path: urlPath,
      method,
      headers: data ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) } : {},
    }, (response) => {
      const chunks = [];
      response.on('data', (chunk) => chunks.push(chunk));
      response.on('end', () => {
        try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); }
        catch (err) { resolve({}); }
      });
    });
    req.on('error', () => resolve({}));
    req.end(data);
  });
}
async function readOrder(session, id) {
  const result = await panelRequest('read', { collection: 'orders', id, dfs_token: session.token });
  const json = (result && result.json) || {};
  const data = json.data && typeof json.data === 'object' ? json.data : (json.doc && json.doc.data) || null;
  if (!data) return null;
  return { id, ...data };
}
function numOrNull(value) {
  if (value == null || value === '') return null;
  const n = typeof value === 'number' ? value : parseFloat(String(value).replace(',', '.'));
  return Number.isFinite(n) ? n : null;
}
function sumRange(qty, start, end) {
  const a = numOrNull(start);
  const b = numOrNull(end);
  if (a == null && b == null) return null;
  const count = Math.max(0, Math.floor(Number(qty) || 0));
  if (count === 0) return 0;
  if (a == null) return count * b;
  if (b == null || a === b) return count * a;
  const step = a <= b ? 1 : -1;
  const seq = [];
  let cursor = a;
  while (seq.length < 10000 && (step > 0 ? cursor <= b + 1e-9 : cursor >= b - 1e-9)) {
    seq.push(Math.round(cursor * 100) / 100);
    cursor += step;
  }
  if (!seq.length) seq.push(a);
  let total = 0;
  for (let i = 0; i < count; i += 1) total += seq[i % seq.length];
  return Math.round(total * 100) / 100;
}
function minuteStamp(iso) {
  const date = iso ? new Date(iso) : new Date();
  const value = Number.isNaN(date.getTime()) ? new Date() : date;
  const pad = (n) => String(n).padStart(2, '0');
  return value.getFullYear() + '-' + pad(value.getMonth() + 1) + '-' + pad(value.getDate()) + 'T' + pad(value.getHours()) + ':' + pad(value.getMinutes());
}
async function depositFor(session, order) {
  const contas = order.type === 'contas' || order.type === 'media';
  if (!contas) {
    return Number((order.amountData && (order.amountData.valorMontante || order.amountData.deposit)) || 0);
  }
  const faixa = String((order.accountData && order.accountData.faixaDeposito) || '').trim();
  const qty = Number((order.accountData && order.accountData.qtdContas) || 0);
  if (faixa && qty > 0 && order.companyId) {
    try {
      const result = await panelRequest('query', {
        collection: 'calculatorRanges',
        filters: [{ field: 'companyId', op: '==', value: order.companyId }],
        limit: 0,
        dfs_token: session.token,
      });
      const row = rowsOf(result).find((item) => item.id === faixa || String(item.nome || '') === faixa);
      if (row) {
        const summed = sumRange(qty, row.somaInicio, row.somaFim);
        if (summed != null) return summed;
      }
    } catch (err) {}
  }
  return Number((order.accountData && order.accountData.deposit) || 0);
}
async function operationFromOrder(session, order) {
  const contas = order.type === 'contas' || order.type === 'media';
  const module = order.type === 'media' ? 'media' : contas ? 'contas' : 'montante';
  const now = new Date().toISOString();
  const deposit = await depositFor(session, order);
  const blogger = contas
    ? Number((order.accountData && order.accountData.blogger) ?? order.blogger ?? 0)
    : Number((order.amountData && order.amountData.blogger) ?? order.blogger ?? 0);
  const links = splitLinks(order.links);
  const discount = Number(order.discountPercentage || 0);
  const notes = [
    'Vinculado ao Pedido Código: ' + (order.orderCode || '') + '.',
    discount ? '(Desconto: ' + discount + '%)' : '',
    order.pixReceivedBy ? 'Pix: ' + order.pixReceivedBy + '.' : '',
    order.notes || '',
  ].filter(Boolean).join(' ');
  const payload = {
    date: minuteStamp(order.createdAt),
    operatorId: session.userId || '',
    companyId: order.companyId,
    clientId: order.clientId || '',
    clientName: order.clientName || 'Cliente',
    accountName: order.clientName || 'Cliente',
    phone: order.phone || '',
    houseLink: links[0] || '',
    houseLinks: links,
    requestedAccounts: contas
      ? Number((order.accountData && order.accountData.qtdContas) || 1)
      : Number((order.amountData && order.amountData.quantidade) || 1),
    clearedAccounts: 0,
    withdrawnAccounts: 0,
    deposit: Number(deposit) || 0,
    withdrawal: 0,
    blogger: Number(blogger) || 0,
    originalAmount: Number(order.originalAmount ?? order.totalValue ?? 0),
    discountPercentage: discount,
    discountAmount: Number(order.discountAmount || 0),
    discountApplied: discount,
    finalAmount: Number(order.finalAmount ?? order.totalValue ?? 0),
    module,
    notes: notes.trim(),
    orderId: order.id,
    orderCode: order.orderCode || '',
    verificado: false,
    promocao: !!order.promocao, // Contas e Montante: só se o pedido veio marcado
    depositRange: '',
    createdAt: now,
    updatedAt: now,
  };
  if (contas && order.accountData) payload.depositRange = order.accountData.faixaDeposito || order.accountData.grupo || '';
  if (!contas && order.amountData && order.amountData.rollover) payload.rollover = order.amountData.rollover;
  return payload;
}
async function passTurnIfMine(sector) {
  const state = await localRequest(Number(process.env.DFS_PORT || 8767) || 8767, 'GET', '/fila/estado', null);
  const ops = sector === 'montante' ? state.montante : sector === 'media' ? (state.media || state.contas) : state.contas;
  const me = String((state.me && state.me.id) || '');
  const active = (Array.isArray(ops) ? ops : []).filter((op) => op && op.active !== false);
  if (!me || !active[0] || String(active[0].userId) !== me || active.length < 2) return 'not-their-turn';
  const result = await localRequest(Number(process.env.DFS_PORT || 8767) || 8767, 'POST', '/fila/acao', { action: 'pass', sector });
  return result && result.ok ? 'skipped' : 'not-their-turn';
}
async function acceptDesignated(session, orderId, options) {
  const claim = !!(options && options.claim);
  const takeOver = !!(options && options.takeOver);
  const order = await readOrder(session, orderId);
  if (!order) throw new Error('Pedido não encontrado.');
  if (order.status === 'Finalizado' || order.status === 'Concluído' || order.status === 'Cancelado') throw new Error('Este pedido já foi finalizado ou cancelado.');
  const meId = String(session.userId || '');
  const name = session.name || '';
  if (order.responsibleOperatorId && order.responsibleOperatorId !== meId) {
    throw new Error('Este pedido já foi assumido por outro operador (' + (order.responsibleOperatorName || 'outro operador') + ').');
  }
  const assigned = String(order.assignedOperatorId || '');
  const takeover = takeOver && !!assigned && assigned !== meId;
  if (takeover && !canEditOrders(session)) {
    throw new Error('Só ADM Master ou quem tem a tag de editar pedidos assume o de outra pessoa.');
  }
  if (!takeover && assigned && assigned !== meId && !canEditOrders(session)) {
    throw new Error('Este pedido está designado exclusivamente para ' + (order.assignedOperatorName || 'outro operador') + '.');
  }
  if (claim && order.operationId) {
    return { ok: true, already: true, message: 'A operação já está registrada.' };
  }
  const now = new Date().toISOString();
  let operationId = order.operationId || '';
  // Primeiro marca Assumido/aceito — some o alerta/sirene na hora, sem esperar criar a operação.
  const early = {
    status: 'Assumido',
    assignmentAccepted: true,
    assignmentAcceptedAt: now,
    responsibleOperatorId: meId,
    responsibleOperatorName: name,
    assumedAt: now,
    startedAt: order.startedAt || now,
  };
  if (claim) {
    early.assignedOperatorId = meId;
    early.assignedOperatorName = name;
  }
  if (operationId) early.operationId = operationId;
  await writeOrder(session, order, early);
  Object.assign(order, early);

  // Passa a vez na hora (antes de criar operação) — senão a sirene da fila fica tocando no aceite.
  const sector = order.type === 'montante' ? 'montante' : order.type === 'media' ? 'media' : 'contas';
  let jumped = 'not-their-turn';
  if (!claim) {
    try { jumped = await passTurnIfMine(sector); } catch (e) { jumped = 'not-their-turn'; }
  }

  if (!operationId) {
    const created = await panelRequest('write', {
      op: 'create',
      collection: 'operations',
      data: await operationFromOrder(session, order),
      dfs_token: session.token,
    });
    const json = (created && created.json) || {};
    operationId = json.id || (json.data && json.data.id) || '';
    if (created.status >= 400 || !operationId) throw new Error((json.message) || 'Não registrei a operação.');
    await writeOrder(session, order, { operationId });
    order.operationId = operationId;
  }
  const busyName = order.assignedOperatorName || 'o operador designado';
  const note = takeover
    ? 'Pedido assumido por ' + (name || 'operador') + ' porque ' + busyName + ' estava ocupado. Operação #' + String(operationId).slice(0, 6) + ' registrada.'
    : claim
      ? 'Pedido assumido por ' + (name || 'operador') + '. Operação #' + String(operationId).slice(0, 6) + ' iniciada.'
      : 'Pedido aceito e assumido por ' + (name || 'operador') + '. Operação registrada.';
  await addHistory(session, order, 'Pedido assumido', note);
  if (claim) {
    const code = order.orderCode || '';
    return {
      ok: true,
      message: takeover
        ? 'Pedido ' + code + ' assumido. A operação ficou registrada para você.'
        : 'Pedido ' + code + ' assumido. A operação já está registrada.',
    };
  }
  return { ok: true, skipped: jumped === 'skipped' };
}
function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(body);
}
function money(order) {
  const value = Number(order.totalValue || order.finalAmount || 0);
  return Number.isFinite(value) ? value : 0;
}
function splitLinks(value) {
  if (!value) return [];
  if (Array.isArray(value)) return value.map((part) => String(part || '').trim()).filter(Boolean);
  return String(value).split(/[\n;|]+/).map((part) => part.trim()).filter(Boolean);
}
function markedModules(order) {
  const added = order.addedModules;
  const has = added && (added.contas !== undefined || added.montante !== undefined);
  return {
    contas: has ? !!added.contas : order.type === 'contas',
    montante: has ? !!added.montante : order.type === 'montante',
    media: has ? !!added.media : order.type === 'media',
  };
}
function publicOrder(order) {
  return {
    id: order.id,
    orderCode: order.orderCode || '',
    type: order.type || '',
    clientName: order.clientName || '',
    phone: order.phone || '',
    companyId: order.companyId || '',
    companyName: order.companyName || '',
    status: order.status || '',
    priority: order.priority || 'Normal',
    assignedOperatorId: order.assignedOperatorId || '',
    assignedOperatorName: order.assignedOperatorName || '',
    responsibleOperatorId: order.responsibleOperatorId || '',
    responsibleOperatorName: order.responsibleOperatorName || '',
    registeredByName: order.registeredByName || '',
    createdAt: order.createdAt || '',
    notes: order.notes || '',
    links: splitLinks(order.links),
    assignmentAccepted: order.assignmentAccepted === true,
    pixReceivedBy: order.pixReceivedBy || '',
    totalValue: money(order),
    originalAmount: Number(order.originalAmount || 0),
    discountPercentage: Number(order.discountPercentage || 0),
    discountAmount: Number(order.discountAmount || 0),
    blogger: Number(order.blogger || (order.accountData && order.accountData.blogger) || (order.amountData && order.amountData.blogger) || 0),
    faixa: (order.accountData && order.accountData.faixaDeposito) || '',
    qtd: Number((order.accountData && order.accountData.qtdContas) || 0),
    grupo: (order.accountData && order.accountData.grupo) || '',
    valorPorConta: Number((order.accountData && order.accountData.valorPorConta) || 0),
    quantidade: Number((order.amountData && order.amountData.quantidade) || 0),
    valorMontante: Number((order.amountData && order.amountData.valorMontante) || 0),
    rollover: (order.amountData && order.amountData.rollover) || '',
    addedModules: order.addedModules && typeof order.addedModules === 'object' ? order.addedModules : null,
    version: Number(order.version || 1),
    operationId: order.operationId || '',
    withdrawal: moneyOf(order.withdrawal),
    saques: Array.isArray(order.saques) ? order.saques.map((item) => String(item)) : [],
  };
}
/** Cargo/perms efetivos da empresa (igual AuthContext do site: companyLinks do vínculo). */
function companyLinkOf(userOrSession, companyId) {
  const cid = String(companyId || '').trim();
  const links = Array.isArray(userOrSession && userOrSession.companyLinks) ? userOrSession.companyLinks : [];
  if (!cid || !links.length) return null;
  return links.find((link) => link && String(link.companyId || '') === cid) || null;
}
function applyCompanyContext(session, companyId) {
  const next = { ...(session || {}) };
  const cid = String(companyId || next.companyId || '').trim();
  if (cid) next.companyId = cid;
  if (String(next.role || '') === 'ADM_MASTER') return next;
  const link = companyLinkOf(next, cid);
  if (link) {
    if (link.role) next.role = String(link.role);
    if (Array.isArray(link.permissions)) next.permissions = link.permissions.slice();
    if (link.companyName || link.name) next.companyName = String(link.companyName || link.name);
  }
  return next;
}
function userBelongsToCompany(user, companyId) {
  const cid = String(companyId || '').trim();
  if (!cid || !user) return false;
  if (String(user.companyId || '') === cid) return true;
  const links = Array.isArray(user.companyLinks) ? user.companyLinks : [];
  return links.some((link) => {
    if (!link || String(link.companyId || '') !== cid) return false;
    if (link.status && String(link.status) !== 'active') return false;
    return true;
  });
}
function effectiveUserRole(user, companyId) {
  if (!user) return '';
  if (String(user.role || '') === 'ADM_MASTER') return 'ADM_MASTER';
  const link = companyLinkOf(user, companyId);
  if (link && link.role) return String(link.role);
  return String(user.role || '');
}
function effectiveUserPermissions(user, companyId) {
  if (!user) return [];
  if (String(user.role || '') === 'ADM_MASTER') {
    return Array.isArray(user.permissions) ? user.permissions.slice() : [];
  }
  const link = companyLinkOf(user, companyId);
  if (link && Array.isArray(link.permissions)) return link.permissions.slice();
  return Array.isArray(user.permissions) ? user.permissions.slice() : [];
}
function isManager(session) {
  return session.role === 'ADM_MASTER' || session.role === 'SOCIO';
}
function hasPerm(session, id) {
  if (!session) return false;
  if (session.role === 'ADM_MASTER') return true;
  return Array.isArray(session.permissions) && session.permissions.includes(id);
}
/** Igual ao site (canRegisterOrder): Dashboard + Registro de Pedido. */
function canRegisterOrder(session) {
  if (!session) return false;
  if (session.role === 'ADM_MASTER') return true;
  return hasPerm(session, 'dashboard') && hasPerm(session, 'dashboard_order_registration');
}
/** Registro Central (não a Fila): sessão própria. */
function isRegistroApp() {
  return sessionName === 'painel-sessao-registro.json'
    || String(process.env.DFS_APP || '').trim().toLowerCase() === 'registro';
}
function registroDeniedPayload(session) {
  return {
    ok: true,
    needPermission: true,
    canRegister: false,
    message: 'Entre em contato com o administrador da empresa para liberar a permissão.',
    me: {
      id: session && session.userId ? session.userId : '',
      name: session && session.name ? session.name : '',
      role: session && session.role ? session.role : '',
      companyId: session && session.companyId ? session.companyId : '',
      companyName: session && session.companyName ? session.companyName : '',
      permissions: session && Array.isArray(session.permissions) ? session.permissions : [],
    },
    companyName: session && session.companyName ? session.companyName : '',
  };
}
function canViewOrders(session) {
  return hasPerm(session, 'order_queue_view');
}
function canEditOrders(session) {
  return hasPerm(session, 'order_queue_edit');
}
function canExcludeOrders(session) {
  return hasPerm(session, 'order_queue_exclude');
}
function canOversee(session) {
  return canEditOrders(session);
}
/** Saque de pedido concluído: mesma regra de módulo do Dashboard (Contas/Montante liberados ao usuário). */
function canEditConcludedSaque(session, order) {
  if (!session) return false;
  if (session.role === 'ADM_MASTER' || canOversee(session)) return true;
  const perms = Array.isArray(session.permissions) ? session.permissions : [];
  const contas = perms.includes('contas');
  const montante = perms.includes('montante');
  if (contas === montante) return true;
  return contas ? order.type === 'contas' : order.type === 'montante';
}
function waitingStatus(status) {
  return status === 'Aguardando operador' || status === 'Registrado' || status === 'Retornado para fila';
}
function canSeeOrder(session, order) {
  if (canViewOrders(session)) return true;
  const me = String(session.userId || '');
  if (!me) return false;
  if (waitingStatus(order.status)) return true;
  if (order.status === 'Designado') return String(order.assignedOperatorId || '') === me;
  return String(order.responsibleOperatorId || '') === me;
}
async function writeOrder(session, order, data) {
  const now = new Date().toISOString();
  const updated = await panelRequest('write', {
    op: 'update',
    collection: 'orders',
    id: order.id,
    merge: true,
    data: { ...data, version: Number(order.version || 1) + 1, updatedAt: now },
    dfs_token: session.token,
  });
  if (updated.status >= 400) throw new Error((updated.json && updated.json.message) || 'Não atualizei o pedido.');
  return now;
}
async function addHistory(session, order, action, notes) {
  await panelRequest('write', {
    op: 'create',
    collection: 'orderHistory',
    data: {
      orderId: order.id,
      companyId: order.companyId || '',
      action,
      userId: session.userId || '',
      userName: session.name || '',
      userRole: session.role || 'OPERADOR',
      timestamp: new Date().toISOString(),
      notes,
    },
    dfs_token: session.token,
  });
}
async function toggleModule(session, id, module) {
  if (module !== 'contas' && module !== 'montante' && module !== 'media') throw new Error('Módulo inválido.');
  const order = await readOrder(session, id);
  if (!order) throw new Error('Pedido não encontrado.');
  if (!canOversee(session) && order.responsibleOperatorId !== session.userId) {
    throw new Error('Só ADM Master ou quem tem a tag de editar pedidos altera o módulo.');
  }
  const added = markedModules(order);
  added[module] = !added[module];
  await writeOrder(session, order, { addedModules: added });
  return { ok: true, addedModules: added };
}
async function finishOrder(session, id, done) {
  const order = await readOrder(session, id);
  if (!order) throw new Error('Pedido não encontrado.');
  const admin = canOversee(session);
  const mine = order.responsibleOperatorId === session.userId;
  if (order.status === 'Cancelado') throw new Error('Pedido cancelado.');
  if (order.status === 'Concluído') throw new Error('Este pedido já foi concluído.');
  if (!done && !admin) throw new Error('Só ADM Master ou quem tem a tag de editar pedidos desmarca a finalização.');
  if (done && order.status === 'Finalizado') return { ok: true, status: order.status };
  if (!done && order.status !== 'Finalizado') return { ok: true, status: order.status };
  const allowed = admin || (mine && (order.status === 'Assumido' || order.status === 'Em andamento' || order.status === 'Finalizado'));
  if (!allowed) throw new Error('Só quem assumiu o pedido marca como finalizado.');
  const name = session.name || 'operador';
  if (done) {
    // Se a operação no site já tem saque (cash), vai direto pra Concluído — espelho do site.
    const linked = order.operationId ? await readOperation(session, order.operationId) : null;
    const pack = linked ? saqueLinesOf(linked) : { withdrawal: 0, saques: [] };
    const hasSaque = pack.withdrawal > 0 || (linked && linked.verificado === true);
    if (hasSaque) {
      const saved = await saveOrderSaque(session, order, pack.saques.length ? pack.saques : [String(pack.withdrawal)], true);
      await writeOrder(session, order, {
        status: 'Concluído',
        statusBeforeFinish: order.status,
        finishedAt: new Date().toISOString(),
        concludedAt: new Date().toISOString(),
        withdrawal: saved.withdrawal,
        saques: saved.saques,
      });
      await addHistory(session, order, 'Pedido concluído', 'Saque já estava na operação do site. Pedido foi direto para Concluído.');
      return { ok: true, status: 'Concluído', withdrawal: saved.withdrawal, saques: saved.saques, operation: saved.operation || null };
    }
    await writeOrder(session, order, { status: 'Finalizado', statusBeforeFinish: order.status, finishedAt: new Date().toISOString() });
    const op = order.operationId ? 'Pedido finalizado com a operação #' + String(order.operationId).slice(0, 6) + '.' : 'Pedido finalizado por ' + name + '.';
    await addHistory(session, order, 'Pedido finalizado', op);
    return { ok: true, status: 'Finalizado' };
  }
  const previous = order.statusBeforeFinish;
  const status = previous && previous !== 'Finalizado' && previous !== 'Cancelado'
    ? previous
    : (order.responsibleOperatorId ? 'Assumido' : order.assignedOperatorId ? 'Designado' : 'Aguardando operador');
  await writeOrder(session, order, { status, statusBeforeFinish: null, finishedAt: null });
  await addHistory(session, order, 'Finalização desmarcada', 'Pedido voltou para ' + status + ' por ' + name + '.');
  return { ok: true, status };
}
function moneyOf(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  const text = String(value || '').trim().replace(/\s/g, '').replace(/R\$/g, '');
  if (!text) return 0;
  const normal = text.includes(',') ? text.replace(/\./g, '').replace(',', '.') : text;
  const n = parseFloat(normal);
  return Number.isFinite(n) ? n : 0;
}
function withdrawalOf(op) {
  const direct = moneyOf(op && op.withdrawal);
  if (direct > 0) return direct;
  const list = op && (Array.isArray(op.saques) ? op.saques : (op.calculatorData && Array.isArray(op.calculatorData.withdrawals) ? op.calculatorData.withdrawals : []));
  if (!Array.isArray(list)) return 0;
  return list.reduce((sum, item) => sum + moneyOf(item && typeof item === 'object' ? (item.value ?? item.amount ?? item.valor) : item), 0);
}
function typedWithdrawal(values) {
  if (!Array.isArray(values)) return null;
  const filled = values.map((item) => String(item || '').trim()).filter(Boolean);
  if (!filled.length) return null;
  return Math.round(filled.reduce((sum, item) => sum + moneyOf(item), 0) * 100) / 100;
}
function localOpFiles() {
  const files = [];
  const root = path.join(dataDir, 'operacoes.json');
  if (fs.existsSync(root)) files.push(root);
  const perfis = path.join(dataDir, 'perfis');
  if (fs.existsSync(perfis)) {
    fs.readdirSync(perfis).forEach((name) => {
      const file = path.join(perfis, name, 'operacoes.json');
      if (fs.existsSync(file)) files.push(file);
    });
  }
  return files;
}
function dropLocalOp(operationId, orderId) {
  localOpFiles().forEach((file) => {
    try {
      const data = JSON.parse(fs.readFileSync(file, 'utf8'));
      const ops = Array.isArray(data.ops) ? data.ops : null;
      if (!ops) return;
      const next = ops.filter((op) => {
        const samePanel = operationId && String(op.panelId || '') === String(operationId);
        const sameOrder = orderId && String(op.orderId || '') === String(orderId);
        return !samePanel && !sameOrder;
      });
      if (next.length === ops.length) return;
      data.ops = next;
      fs.writeFileSync(file, JSON.stringify(data));
    } catch (err) { /* a cópia local some no próximo sync */ }
  });
}
async function dropLinkedOperations(session, order) {
  const ids = new Set();
  if (order && order.operationId) ids.add(String(order.operationId));
  if (order && order.id) {
    try {
      const found = await panelRequest('query', {
        collection: 'operations',
        filters: [{ field: 'orderId', op: '==', value: order.id }],
        limit: 0,
        dfs_token: session.token,
      });
      rowsOf(found).forEach((op) => {
        if (op && op.id) ids.add(String(op.id));
      });
    } catch (err) { /* ainda apaga a operação ligada no pedido */ }
  }
  for (const id of ids) {
    const removed = await panelRequest('write', {
      op: 'delete',
      collection: 'operations',
      id,
      dfs_token: session.token,
    });
    const json = (removed && removed.json) || {};
    if (!removed || removed.status >= 400 || json.ok === false) {
      throw new Error(json.message || 'Não apaguei a operação do pedido cancelado.');
    }
    dropLocalOp(id, order && order.id);
  }
  if (order && order.id) dropLocalOp('', order.id);
  invalidateOpsCache();
}
function patchLocalOp(operationId, orderId, patch) {
  localOpFiles().forEach((file) => {
    try {
      const data = JSON.parse(fs.readFileSync(file, 'utf8'));
      const ops = Array.isArray(data.ops) ? data.ops : null;
      if (!ops) return;
      let changed = false;
      ops.forEach((op) => {
        const same = String(op.panelId || '') === String(operationId) || String(op.orderId || '') === String(orderId);
        if (!same) return;
        if (patch.withdrawal != null) op.withdrawal = patch.withdrawal;
        if (Array.isArray(patch.saques)) op.saques = patch.saques.map((item) => String(item));
        if (patch.gross != null) op.gross = patch.gross;
        if (patch.commission != null) op.commission = patch.commission;
        if (patch.net != null) op.net = patch.net;
        if (patch.verificado === true) op.verificado = true;
        changed = true;
      });
      if (changed) fs.writeFileSync(file, JSON.stringify(data));
    } catch (err) { /* o histórico local continua no painel */ }
  });
}
function rememberReady(map, key, info) {
  if (!key) return;
  const current = map.get(String(key));
  if (!current) { map.set(String(key), info); return; }
  map.set(String(key), {
    verificado: current.verificado || info.verificado,
    withdrawal: Math.max(current.withdrawal, info.withdrawal),
    saques: (info.saques && info.saques.length) ? info.saques : (current.saques || []),
  });
}
function saqueLinesOf(op) {
  const raw = op && (Array.isArray(op.saques) ? op.saques : (op.calculatorData && Array.isArray(op.calculatorData.withdrawals) ? op.calculatorData.withdrawals : []));
  const lines = Array.isArray(raw)
    ? raw.map((item) => String(item && typeof item === 'object' ? (item.value ?? item.amount ?? item.valor ?? '') : (item ?? ''))).filter((item) => moneyOf(item) > 0)
    : [];
  const withdrawal = withdrawalOf(op);
  if (!lines.length && withdrawal > 0) lines.push(String(withdrawal));
  return { withdrawal, saques: lines };
}
function readyFromOp(op) {
  const pack = saqueLinesOf(op);
  const checked = op && op.verificado === true;
  if (!checked && !(pack.withdrawal > 0)) return null;
  return { verificado: checked, withdrawal: pack.withdrawal, saques: pack.saques };
}
async function readOperation(session, id) {
  const read = await panelRequest('read', { collection: 'operations', id, dfs_token: session.token });
  if (!read || read.status >= 400) return null;
  const json = read.json || {};
  const op = json.data && typeof json.data === 'object' ? json.data : (json.doc && json.doc.data) || null;
  return op && typeof op === 'object' ? op : null;
}
async function saveOrderSaque(session, order, values, markChecked) {
  const typed = typedWithdrawal(values);
  const op = order.operationId ? await readOperation(session, order.operationId) : null;
  const withdrawal = typed == null ? (op ? withdrawalOf(op) : moneyOf(order.withdrawal)) : typed;
  const saques = typed == null
    ? (op && Array.isArray(op.saques) ? op.saques : (withdrawal > 0 ? [String(withdrawal)] : (Array.isArray(order.saques) ? order.saques : [])))
    : values.map((item) => String(item || '').trim()).filter(Boolean);
  if (order.operationId) {
    const calc = Object.assign({}, (op && op.calculatorData) || {});
    calc.withdrawals = saques.slice();
    calc.totalWithdrawals = withdrawal;
    const patch = {
      withdrawal,
      saques,
      calculatorData: calc,
      updatedAt: new Date().toISOString(),
    };
    if (markChecked) patch.verificado = true;
    const saved = await panelRequest('write', {
      op: 'update',
      collection: 'operations',
      id: order.operationId,
      merge: true,
      data: patch,
      dfs_token: session.token,
    });
    const savedJson = (saved && saved.json) || {};
    if (saved.status >= 400 || savedJson.ok === false) throw new Error(savedJson.message || 'Não gravei o saque na operação.');
    const savedOp = savedJson.data && typeof savedJson.data === 'object' ? savedJson.data : {};
    // O site já recalcula gross/net/commission no write; o topo da Fila espelha esse retorno.
    const siteOp = Object.assign({}, op || {}, savedOp, {
      id: order.operationId,
      orderId: order.id || (op && op.orderId) || '',
      withdrawal,
      saques,
    });
    patchLocalOp(order.operationId, order.id, {
      withdrawal,
      saques,
      gross: siteOp.grossProfit,
      commission: siteOp.commission,
      net: siteOp.netProfit,
      verificado: markChecked === true,
    });
    const kpi = syncOpsCacheFromSite(siteOp);
    invalidateOpsCache();
    await writeOrder(session, order, { withdrawal, saques });
    return { withdrawal, saques, operation: kpi };
  }
  invalidateOpsCache();
  await writeOrder(session, order, { withdrawal, saques });
  return { withdrawal, saques, operation: null };
}
async function storeSaque(session, id, values) {
  const order = await readOrder(session, id);
  if (!order) throw new Error('Pedido não encontrado.');
  const concluded = order.status === 'Concluído';
  // Saque só é lançado na operação ao concluir (ou ao editar um já concluído).
  // No Finalizado não grava na operação — evita promover sozinho para Concluído.
  if (!concluded) {
    throw new Error('Informe o saque e clique em Concluído para lançar. Não usa mais o botão OK.');
  }
  if (!canEditConcludedSaque(session, order)) {
    throw new Error('Você não tem o módulo ' + (order.type === 'montante' ? 'Montante' : 'Contas') + ' liberado para editar o saque deste pedido.');
  }
  if (typedWithdrawal(values) == null) throw new Error('Informe o novo valor do saque (use 0 para zerar).');
  const before = moneyOf(order.withdrawal);
  const saved = await saveOrderSaque(session, order, values, true);
  const fmt = (n) => 'R$ ' + (Number(n) || 0).toFixed(2).replace('.', ',');
  try {
    await addHistory(session, order, 'Saque editado', 'Saque do pedido concluído alterado de ' + fmt(before) + ' para ' + fmt(saved.withdrawal) + '.');
  } catch (e) { /* o saque já gravou; histórico é só registro */ }
  return { ok: true, withdrawal: saved.withdrawal, saques: saved.saques, operation: saved.operation || null };
}
async function concludeOrder(session, id, values) {
  const order = await readOrder(session, id);
  if (!order) throw new Error('Pedido não encontrado.');
  if (order.status === 'Concluído') return { ok: true, status: 'Concluído', withdrawal: moneyOf(order.withdrawal) };
  if (order.status !== 'Finalizado') throw new Error('Finalize o pedido antes de concluir.');
  if (!canOversee(session) && order.responsibleOperatorId !== session.userId) {
    throw new Error('Só quem finalizou o pedido, o ADM Master ou quem tem a tag conclui.');
  }
  const saved = await saveOrderSaque(session, order, values, true);
  await writeOrder(session, order, { status: 'Concluído', concludedAt: new Date().toISOString(), withdrawal: saved.withdrawal, saques: saved.saques });
  const note = saved.withdrawal > 0
    ? 'Saque de R$ ' + saved.withdrawal.toFixed(2).replace('.', ',') + ' confirmado. Operação marcada no histórico.'
    : 'Pedido concluído com saque zerado. Operação marcada no histórico.';
  await addHistory(session, order, 'Pedido concluído', note);
  return { ok: true, status: 'Concluído', withdrawal: saved.withdrawal, saques: saved.saques, operation: saved.operation || null };
}
/** Finalizado + saque já no site → Concluído (espelho). Roda a cada carga, antes de responder. */
async function promoteFinalizedWithSaque(session, orders, opsRaw) {
  const pending = (orders || []).filter((order) => order && order.status === 'Finalizado');
  if (!pending.length) return 0;
  const byPanel = new Map();
  const byOrder = new Map();
  function take(id, orderId, info) {
    rememberReady(byPanel, id, info);
    rememberReady(byOrder, orderId, info);
  }
  const raw = Array.isArray(opsRaw) ? opsRaw : (opsCache.raw || []);
  raw.forEach((op) => {
    const info = readyFromOp(op);
    if (!info) return;
    take(op.id, op.orderId, info);
  });
  localOpFiles().forEach((file) => {
    try {
      const data = JSON.parse(fs.readFileSync(file, 'utf8'));
      (Array.isArray(data.ops) ? data.ops : []).forEach((op) => {
        const info = readyFromOp(op);
        if (!info) return;
        take(op.panelId || op.id, op.orderId, info);
      });
    } catch (err) { /* arquivo local ilegível não trava a fila */ }
  });
  let moved = 0;
  for (const order of pending) {
    const info = byPanel.get(String(order.operationId || '')) || byOrder.get(String(order.id || ''));
    if (!info) continue;
    if (!(info.withdrawal > 0) && !info.verificado) continue;
    try {
      if (order.operationId && !info.verificado && info.withdrawal > 0) {
        const saved = await panelRequest('write', {
          op: 'update',
          collection: 'operations',
          id: order.operationId,
          merge: true,
          data: { verificado: true, updatedAt: new Date().toISOString() },
          dfs_token: session.token,
        });
        if (saved && saved.status < 400) {
          patchLocalOp(order.operationId, order.id, { verificado: true });
          info.verificado = true;
        }
      }
      await writeOrder(session, order, {
        status: 'Concluído',
        concludedAt: new Date().toISOString(),
        withdrawal: info.withdrawal,
        saques: Array.isArray(info.saques) ? info.saques : [],
      });
      order.status = 'Concluído';
      order.withdrawal = info.withdrawal;
      order.saques = Array.isArray(info.saques) ? info.saques.slice() : [];
      order.concludedAt = new Date().toISOString();
      moved += 1;
    } catch (err) { /* tenta o próximo pedido */ }
  }
  if (moved) invalidateOpsCache();
  return moved;
}
async function actOnOrder(session, id, action, reason) {
  const order = await readOrder(session, id);
  if (!order) throw new Error('Pedido não encontrado.');
  if (order.status === 'Finalizado' || order.status === 'Concluído' || order.status === 'Cancelado') throw new Error('Este pedido já foi finalizado ou cancelado.');
  if (!canExcludeOrders(session)) throw new Error('Só ADM Master ou quem tem a tag de adicionar ou excluir pedido cancela ou devolve o pedido.');
  const note = String(reason || '').trim();
  if (!note) throw new Error('Informe o motivo da ação.');
  const name = session.name || 'operador';
  if (action === 'return') {
    await dropLinkedOperations(session, order);
    await writeOrder(session, order, {
      status: 'Retornado para fila',
      responsibleOperatorId: null,
      responsibleOperatorName: null,
      assignedOperatorId: null,
      assignedOperatorName: null,
      assignmentAccepted: true,
      operationId: null,
      returnedAt: new Date().toISOString(),
    });
    await addHistory(session, order, 'Pedido retornado à fila', 'Pedido retornado à fila por ' + name + '. A operação saiu do registro. Motivo: ' + note);
    return { ok: true, status: 'Retornado para fila' };
  }
  if (action === 'cancel') {
    await dropLinkedOperations(session, order);
    await writeOrder(session, order, {
      status: 'Cancelado',
      cancelledAt: new Date().toISOString(),
      operationId: null,
    });
    await addHistory(session, order, 'Pedido cancelado', 'Pedido cancelado por ' + name + '. A operação foi excluída. Motivo: ' + note);
    return { ok: true, status: 'Cancelado' };
  }
  throw new Error('Ação inválida.');
}

let saqueCache = null;
let opsCache = { at: 0, token: '', rows: [], raw: [], periodKey: '' };
let opsOrdersSig = '';
// Espelho do site: no máximo 1 ciclo do poll da Fila (5s). Não inventa lucro local.
const OPS_CACHE_MS = 5e3;
const saqueWritten = new Set();
function compactOperation(op) {
  const module = String(op.module || op.type || '').toLowerCase();
  const dateRaw = String(op.date || op.createdAt || '');
  return {
    id: op.id || '',
    orderId: op.orderId || '',
    companyId: String(op.companyId || ''),
    operatorId: String(op.operatorId || op.userId || op.createdBy || ''),
    module: module === 'media' ? 'media' : (module === 'montante' ? 'montante' : 'contas'),
    date: dateRaw.slice(0, 10),
    deposit: moneyOf(op.deposit),
    withdrawal: withdrawalOf(op),
    blogger: moneyOf(op.blogger),
    commission: moneyOf(op.commission) + moneyOf(op.commissionAbatement),
    grossProfit: moneyOf(op.grossProfit),
    netProfit: moneyOf(op.netProfit),
    requestedAccounts: Number(op.requestedAccounts || op.qtdContas || 0) || 0,
  };
}
function compactExpense(row) {
  return {
    id: row.id || '',
    companyId: String(row.companyId || ''),
    operatorId: String(row.operatorId || ''),
    date: String(row.date || '').slice(0, 10),
    value: moneyOf(row.value),
  };
}
function isOperatorSession(session) {
  const role = String((session && session.role) || '');
  return role === 'OPERADOR' || role === 'OPERATOR';
}
/** Espelho Dashboard: empresa + módulos liberados + (operador = só o dele). */
function dashboardOpsForSession(session, rows) {
  let list = operationsForSession(session, rows);
  const role = String((session && session.role) || '');
  if (role !== 'ADM_MASTER') {
    const perms = Array.isArray(session.permissions) ? session.permissions : [];
    if (perms.length) {
      list = list.filter((op) => perms.indexOf(op.module) >= 0);
    }
  }
  if (isOperatorSession(session)) {
    const me = String(session.userId || '').toLowerCase();
    const email = String(session.email || '').toLowerCase();
    list = list.filter((op) => {
      const id = String(op.operatorId || '').toLowerCase();
      return id !== '' && (id === me || (email && id === email));
    });
  }
  return list;
}
function dashboardExpensesForSession(session, rows) {
  let list = Array.isArray(rows) ? rows.slice() : [];
  const companyId = String((session && session.companyId) || '').trim();
  if (String((session && session.role) || '') === 'ADM_MASTER') {
    if (!companyId) return [];
    list = list.filter((e) => String(e.companyId || '') === companyId);
  } else if (companyId) {
    list = list.filter((e) => String(e.companyId || '') === companyId);
  }
  const perms = Array.isArray(session && session.permissions) ? session.permissions : [];
  if (String((session && session.role) || '') !== 'ADM_MASTER' && perms.length && perms.indexOf('expenses') < 0) {
    return [];
  }
  if (isOperatorSession(session)) {
    const me = String(session.userId || '').toLowerCase();
    const email = String(session.email || '').toLowerCase();
    list = list.filter((e) => {
      const id = String(e.operatorId || '').toLowerCase();
      return id !== '' && (id === me || (email && id === email));
    });
  }
  return list;
}
async function loadExpensesForPeriod(session, bounds) {
  const token = String(session && session.token || '');
  if (!token) return [];
  try {
    const filters = [];
    const companyId = String(session.companyId || '').trim();
    if (companyId) filters.push({ field: 'companyId', op: '==', value: companyId });
    if (bounds && bounds.from) {
      filters.push({ field: 'date', op: '>=', value: bounds.from });
      filters.push({ field: 'date', op: '<=', value: bounds.to + 'T23:59:59' });
    }
    const result = await panelRequest('query', {
      collection: 'expenses',
      filters,
      limit: 0,
      dfs_token: token,
    });
    return rowsOf(result).map(compactExpense);
  } catch (err) {
    return [];
  }
}
function invalidateOpsCache() {
  opsCache.at = 0;
  opsCache.periodKey = '';
}
/** Recorte do período (espelho Dashboard/Fila do site): from/to em YYYY-MM-DD local. */
function periodDateBounds(periodId) {
  const today = new Date();
  const ymd = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  const weekStart = (d) => {
    const copy = new Date(d.getFullYear(), d.getMonth(), d.getDate());
    copy.setDate(copy.getDate() - copy.getDay());
    return copy;
  };
  const id = String(periodId || 'hoje');
  if (id === 'hoje') {
    const k = ymd(today);
    return { from: k, to: k };
  }
  if (id === 'ontem') {
    const y = new Date(today);
    y.setDate(y.getDate() - 1);
    const k = ymd(y);
    return { from: k, to: k };
  }
  if (id === 'semana') {
    const start = weekStart(today);
    const end = new Date(start);
    end.setDate(start.getDate() + 6);
    return { from: ymd(start), to: ymd(end) };
  }
  if (id === 'semanaPassada') {
    const start = weekStart(today);
    start.setDate(start.getDate() - 7);
    const end = new Date(start);
    end.setDate(start.getDate() + 6);
    return { from: ymd(start), to: ymd(end) };
  }
  if (id === 'mes') {
    return { from: ymd(new Date(today.getFullYear(), today.getMonth(), 1)), to: ymd(today) };
  }
  if (id === 'mesPassado') {
    const start = new Date(today.getFullYear(), today.getMonth() - 1, 1);
    const end = new Date(today.getFullYear(), today.getMonth(), 0);
    return { from: ymd(start), to: ymd(end) };
  }
  // "tudo": 90 dias — sem data o site só devolve ~180 ops recentes e o Ontem/semana zera.
  const start = new Date(today);
  start.setDate(start.getDate() - 90);
  return { from: ymd(start), to: ymd(today) };
}
/** Só grava no cache o que o site devolveu (compact). Sem recalcular lucro aqui. */
function syncOpsCacheFromSite(siteOp) {
  if (!siteOp) {
    invalidateOpsCache();
    return null;
  }
  const next = compactOperation(siteOp);
  if (!next.id && !next.orderId) {
    invalidateOpsCache();
    return null;
  }
  if (!Array.isArray(opsCache.rows)) opsCache.rows = [];
  const idx = opsCache.rows.findIndex((row) =>
    (next.id && row.id === next.id) || (next.orderId && row.orderId === next.orderId));
  if (idx >= 0) opsCache.rows[idx] = next;
  else opsCache.rows.push(next);
  if (!saqueCache) saqueCache = new Map();
  const pack = {
    withdrawal: next.withdrawal,
    saques: Array.isArray(siteOp.saques) ? siteOp.saques.map(String) : [],
  };
  if (next.id) saqueCache.set('op:' + next.id, pack);
  if (next.orderId) saqueCache.set('order:' + next.orderId, pack);
  return next;
}
function ordersFinanceSig(orders) {
  let sig = '';
  for (let i = 0; i < orders.length; i++) {
    const o = orders[i];
    sig += o.id + ':' + o.status + ':' + (o.operationId || '') + ':' + moneyOf(o.withdrawal) + ';';
  }
  return sig;
}
async function loadOpsCache(session, force, bounds) {
  const token = String(session && session.token || '');
  if (!token) return [];
  const b = bounds && bounds.from
    ? bounds
    : periodDateBounds('tudo');
  const periodKey = String(b.from || '') + '_' + String(b.to || '');
  if (!force && opsCache.rows.length && opsCache.token === token && opsCache.periodKey === periodKey && (Date.now() - opsCache.at) < OPS_CACHE_MS) {
    return opsCache.rows;
  }
  try {
    const filters = [];
    const companyId = String(session && session.companyId || '').trim();
    if (companyId) filters.push({ field: 'companyId', op: '==', value: companyId });
    // Com data o índice do site devolve o período (Dashboard). Sem data só vinham ~180 recentes.
    if (b.from) {
      filters.push({ field: 'date', op: '>=', value: b.from });
      filters.push({ field: 'date', op: '<=', value: b.to + 'T23:59:59' });
    }
    const result = await panelRequest('query', {
      collection: 'operations',
      filters,
      limit: 0,
      dfs_token: token,
    });
    const raw = rowsOf(result);
    const rows = raw.map(compactOperation);
    const nextSaque = new Map();
    raw.forEach((op) => {
      const info = saqueLinesOf(op);
      if (!(info.withdrawal > 0) && !info.saques.length) return;
      const pack = { withdrawal: info.withdrawal, saques: info.saques };
      if (op.id) nextSaque.set('op:' + op.id, pack);
      if (op.orderId) nextSaque.set('order:' + op.orderId, pack);
    });
    saqueCache = nextSaque;
    opsCache = { at: Date.now(), token, rows, raw, periodKey };
    return rows;
  } catch (err) {
    if (opsCache.token === token && opsCache.rows.length && opsCache.periodKey === periodKey) return opsCache.rows;
    return [];
  }
}
function operationsForSession(session, rows) {
  const list = Array.isArray(rows) ? rows : [];
  const companyId = String(session.companyId || '').trim();
  if (!companyId) return [];
  return list.filter((op) => String(op.companyId || '') === companyId);
}
async function copySaquesFromOperations(session, orders) {
  const missing = (order) => (order.status === 'Concluído' || order.status === 'Finalizado')
    && !(moneyOf(order.withdrawal) > 0)
    && !(Array.isArray(order.saques) && order.saques.some((item) => moneyOf(item) > 0));
  if (!orders.some(missing)) return;
  // Não recarrega o período do topo: usa o cache que o /pedidos já pediu (Ontem/Hoje/…).
  if (!saqueCache) await loadOpsCache(session, false);
  if (!saqueCache) return;
  for (const order of orders) {
    if (!missing(order)) continue;
    const pack = saqueCache.get('op:' + (order.operationId || '')) || saqueCache.get('order:' + order.id);
    if (!pack) continue;
    order.withdrawal = pack.withdrawal;
    order.saques = pack.saques.slice();
    if (order.status !== 'Concluído' || saqueWritten.has(order.id)) continue;
    saqueWritten.add(order.id);
    writeOrder(session, order, { withdrawal: pack.withdrawal, saques: pack.saques }).catch(() => { saqueWritten.delete(order.id); });
  }
}

function localDateString(d = new Date()) {
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}
function assignQueuePositions(ops) {
  let n = 0;
  return (ops || []).map((op) => {
    if (op.active === false) return { ...op, position: 0 };
    n += 1;
    return { ...op, position: n };
  });
}
function firstPausedIndex(ops) {
  const idx = (ops || []).findIndex((op) => op.active === false);
  return idx === -1 ? (ops || []).length : idx;
}
function insertAtActiveEnd(ops, op) {
  const next = (ops || []).slice();
  next.splice(firstPausedIndex(next), 0, { ...op, active: true });
  return assignQueuePositions(next);
}
function sendOperatorToPausedEnd(ops, userId) {
  const idx = (ops || []).findIndex((op) => op.userId === userId);
  if (idx === -1) return ops || [];
  const next = ops.slice();
  const [moved] = next.splice(idx, 1);
  next.push({ ...moved, active: false });
  return assignQueuePositions(next);
}
function sendOperatorToActiveEnd(ops, userId, extra = {}) {
  const idx = (ops || []).findIndex((op) => op.userId === userId);
  if (idx === -1) return ops || [];
  const next = ops.slice();
  const [moved] = next.splice(idx, 1);
  next.splice(firstPausedIndex(next), 0, { ...moved, ...extra, active: true });
  return assignQueuePositions(next);
}
// Igual ao site (FloatingQueue): quem está no documento permanece.
// Limpeza real só no wipe do horário armado (ensureQueueAutoReset).
function filterActiveCycleQueueOperators(ops, _resetTime = '00:00', _lastResetAt, _now = new Date()) {
  if (!Array.isArray(ops)) return [];
  return assignQueuePositions(ops);
}
async function readDoc(session, collection, id) {
  const res = await panelRequest('read', { collection, id, dfs_token: session.token });
  const json = (res && res.json) || {};
  if (res.status >= 400) return null;
  if (json.data && typeof json.data === 'object') return { id, ...json.data };
  if (json.doc && json.doc.data) return { id, ...json.doc.data };
  return null;
}
async function writeQueueSector(session, sectorId, operators, updatedBy) {
  const nowIso = new Date().toISOString();
  const res = await panelRequest('write', {
    op: 'set',
    collection: 'queueSectors',
    id: sectorId,
    data: {
      sector: sectorId,
      operators,
      updatedAt: nowIso,
      updatedBy: updatedBy || session.name || '',
    },
    merge: true,
    dfs_token: session.token,
  });
  if (res.status >= 400) {
    const message = (res.json && res.json.message) || 'Não gravei a fila no site.';
    throw new Error(message);
  }
  return operators;
}
async function appendQueueLog(session, payload) {
  try {
    const now = new Date();
    await panelRequest('write', {
      op: 'create',
      collection: 'queueActivityLogs',
      data: {
        sector: payload.sector,
        action: payload.action,
        operatorId: payload.operatorId,
        operatorName: payload.operatorName,
        actorId: payload.actorId || payload.operatorId,
        actorName: payload.actorName || payload.operatorName,
        note: payload.note || '',
        timestamp: now.toISOString(),
        date: localDateString(now),
        time: String(now.getHours()).padStart(2, '0') + ':' + String(now.getMinutes()).padStart(2, '0') + ':' + String(now.getSeconds()).padStart(2, '0'),
      },
      dfs_token: session.token,
    });
  } catch (e) {}
}
function readQueueStateCache() {
  try {
    return JSON.parse(fs.readFileSync(queueStateFile, 'utf8'));
  } catch (e) {
    return null;
  }
}
function writeQueueStateCache(state) {
  try {
    fs.mkdirSync(dataDir, { recursive: true });
    fs.writeFileSync(queueStateFile, JSON.stringify(state));
  } catch (e) {}
}
function readQueuePending() {
  try {
    const data = JSON.parse(fs.readFileSync(queuePendingFile, 'utf8'));
    return Array.isArray(data.items) ? data.items : [];
  } catch (e) {
    return [];
  }
}
function writeQueuePending(items) {
  try {
    fs.mkdirSync(dataDir, { recursive: true });
    fs.writeFileSync(queuePendingFile, JSON.stringify({ items: items || [] }));
  } catch (e) {}
}
function queueStateFromOps(session, contas, montante, meta, media) {
  const meId = String(session.userId || '');
  const contasOps = Array.isArray(contas) ? contas : [];
  const montanteOps = Array.isArray(montante) ? montante : [];
  const mediaOps = Array.isArray(media) ? media : [];
  return {
    ok: true,
    me: { id: meId, name: session.name || '' },
    resetTime: (meta && meta.resetTime) || '00:00',
    resetDate: (meta && meta.resetDate) || '',
    resetMode: (meta && meta.resetMode) || '',
    resetArmedAt: (meta && meta.resetArmedAt) || '',
    lastResetAt: (meta && meta.lastResetAt) || '',
    lastResetType: (meta && meta.lastResetType) || '',
    contas: contasOps,
    montante: montanteOps,
    media: mediaOps,
    meContas: contasOps.find((op) => String(op.userId) === meId) || null,
    meMontante: montanteOps.find((op) => String(op.userId) === meId) || null,
    meMedia: mediaOps.find((op) => String(op.userId) === meId) || null,
  };
}
function buildOnceResetAt(resetDate, resetTime) {
  const date = String(resetDate || '').trim();
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const parts = String(resetTime || '00:00').split(':');
  const target = new Date(date + 'T00:00:00');
  if (isNaN(target.getTime())) return null;
  target.setHours(parseInt(parts[0], 10) || 0, parseInt(parts[1], 10) || 0, 0, 0);
  return target;
}
function resolveQueueResetFire(settings, now = new Date()) {
  const resetTime = String((settings && settings.resetTime) || '').trim();
  const resetDate = String((settings && settings.resetDate) || '').trim();
  const mode = (settings && settings.resetMode) || (resetDate ? 'once' : 'daily');
  if (!resetTime || mode === 'off') return { shouldFire: false, fireAt: null, afterOnce: false, needsArm: false };
  const armedAt = settings && settings.resetArmedAt ? new Date(settings.resetArmedAt).getTime() : 0;
  const lastTs = settings && settings.lastResetAt ? new Date(settings.lastResetAt).getTime() : 0;
  if (!armedAt || isNaN(armedAt)) return { shouldFire: false, fireAt: null, afterOnce: mode === 'once', needsArm: true };
  const lastOk = isNaN(lastTs) ? 0 : lastTs;
  if (mode === 'once' || resetDate) {
    const fireAt = buildOnceResetAt(resetDate, resetTime);
    if (!fireAt) return { shouldFire: false, fireAt: null, afterOnce: true, needsArm: false };
    const t = fireAt.getTime();
    if (t <= armedAt || now.getTime() < t || lastOk >= t) return { shouldFire: false, fireAt, afterOnce: true, needsArm: false };
    return { shouldFire: true, fireAt, afterOnce: true, needsArm: false };
  }
  const parts = String(resetTime).split(':');
  const cycleStart = new Date(now);
  cycleStart.setHours(parseInt(parts[0], 10) || 0, parseInt(parts[1], 10) || 0, 0, 0);
  if (cycleStart.getTime() > now.getTime()) cycleStart.setDate(cycleStart.getDate() - 1);
  const t = cycleStart.getTime();
  if (t <= armedAt || lastOk >= t) return { shouldFire: false, fireAt: cycleStart, afterOnce: false, needsArm: false };
  return { shouldFire: true, fireAt: cycleStart, afterOnce: false, needsArm: false };
}
async function ensureQueueAutoReset(session, settingsDoc) {
  const settings = settingsDoc || {};
  const now = new Date();
  const verdict = resolveQueueResetFire(settings, now);
  const stamp = now.toISOString();
  if (verdict.needsArm) {
    await panelRequest('write', {
      op: 'set',
      collection: 'queueSettings',
      id: 'global',
      merge: true,
      data: { resetArmedAt: stamp, updatedAt: stamp, updatedBy: 'Sistema' },
      dfs_token: session.token,
    });
    return { ...(settings || {}), resetArmedAt: stamp };
  }
  if (!verdict.shouldFire || !verdict.fireAt) return settings;
  const resetTime = settings.resetTime || '00:00';
  const by = verdict.afterOnce
    ? ('Reset Único Automático (' + resetTime + ')')
    : ('Reset Diário Automático (' + resetTime + ')');
  const mark = {
    lastResetAt: verdict.fireAt.toISOString(),
    lastResetType: 'auto',
    lastResetBy: 'Sistema',
    updatedAt: stamp,
    updatedBy: by,
  };
  if (verdict.afterOnce) {
    mark.resetDate = '';
    mark.resetMode = 'off';
  }
  await Promise.all([
    panelRequest('write', {
      op: 'set', collection: 'queueSectors', id: 'contas', merge: true,
      data: { sector: 'contas', operators: [], updatedAt: stamp, updatedBy: by },
      dfs_token: session.token,
    }),
    panelRequest('write', {
      op: 'set', collection: 'queueSectors', id: 'montante', merge: true,
      data: { sector: 'montante', operators: [], updatedAt: stamp, updatedBy: by },
      dfs_token: session.token,
    }),
    panelRequest('write', {
      op: 'set', collection: 'queueSettings', id: 'global', merge: true,
      data: mark,
      dfs_token: session.token,
    }),
  ]);
  return { ...(settings || {}), ...mark };
}
let queueMembersCache = { companyId: '', at: 0, ids: null };

async function memberIdsForCompany(session, companyId) {
  const cid = String(companyId || '').trim();
  if (!cid) return new Set();
  const now = Date.now();
  if (queueMembersCache.companyId === cid && queueMembersCache.ids && (now - queueMembersCache.at) < 15000) {
    return queueMembersCache.ids;
  }
  const users = await panelRequest('query', { collection: 'users', limit: 0, dfs_token: session.token })
    .then((res) => rowsOf(res))
    .catch(() => []);
  const ids = new Set();
  users.forEach((user) => {
    const id = String((user && user.id) || '').trim();
    if (!id) return;
    if (userBelongsToCompany(user, cid)) ids.add(id);
  });
  queueMembersCache = { companyId: cid, at: now, ids };
  return ids;
}

function filterQueueOpsForCompany(ops, memberIds) {
  const list = Array.isArray(ops) ? ops : [];
  if (!memberIds) return assignQueuePositions(list);
  return assignQueuePositions(list.filter((op) => memberIds.has(String((op && op.userId) || ''))));
}

async function scopeQueueStateToCompany(session, state) {
  const cid = String((session && session.companyId) || '').trim();
  // Sem empresa no escopo: não mostra fila de outra empresa.
  if (!cid) {
    return {
      ...queueStateFromOps(session, [], [], state, []),
      companyId: '',
    };
  }
  const members = await memberIdsForCompany(session, cid);
  const scoped = queueStateFromOps(
    session,
    filterQueueOpsForCompany(state.contas, members),
    filterQueueOpsForCompany(state.montante, members),
    state,
    filterQueueOpsForCompany(state.media, members)
  );
  return { ...scoped, companyId: cid };
}

async function loadQueueStateRaw(session) {
  let [settingsDoc, contasDoc, montanteDoc, mediaDoc] = await Promise.all([
    readDoc(session, 'queueSettings', 'global'),
    readDoc(session, 'queueSectors', 'contas'),
    readDoc(session, 'queueSectors', 'montante'),
    readDoc(session, 'queueSectors', 'media').catch(() => null),
  ]);
  settingsDoc = await ensureQueueAutoReset(session, settingsDoc || {});
  if (settingsDoc && (settingsDoc.lastResetType === 'auto')) {
    const refreshed = await Promise.all([
      readDoc(session, 'queueSectors', 'contas'),
      readDoc(session, 'queueSectors', 'montante'),
      readDoc(session, 'queueSectors', 'media').catch(() => null),
    ]);
    contasDoc = refreshed[0];
    montanteDoc = refreshed[1];
    mediaDoc = refreshed[2];
  }
  const resetTime = (settingsDoc && settingsDoc.resetTime) || '00:00';
  const lastResetAt = settingsDoc && settingsDoc.lastResetAt;
  const lastResetType = (settingsDoc && settingsDoc.lastResetType) || '';
  const contas = filterActiveCycleQueueOperators((contasDoc && contasDoc.operators) || [], resetTime, lastResetAt);
  const montante = filterActiveCycleQueueOperators((montanteDoc && montanteDoc.operators) || [], resetTime, lastResetAt);
  const media = filterActiveCycleQueueOperators((mediaDoc && mediaDoc.operators) || [], resetTime, lastResetAt);
  return queueStateFromOps(session, contas, montante, {
    resetTime,
    lastResetAt,
    lastResetType,
    resetDate: (settingsDoc && settingsDoc.resetDate) || '',
    resetMode: (settingsDoc && settingsDoc.resetMode) || '',
    resetArmedAt: (settingsDoc && settingsDoc.resetArmedAt) || '',
  }, media);
}

async function loadQueueState(session) {
  try {
    const raw = await loadQueueStateRaw(session);
    const state = await scopeQueueStateToCompany(session, raw);
    writeQueueStateCache(state);
    return state;
  } catch (e) {
    const cached = readQueueStateCache();
    const cid = String((session && session.companyId) || '').trim();
    if (cached && cached.ok && String(cached.companyId || '') === cid) {
      return { ...cached, offline: true, message: 'Site fora do ar — fila do último estado neste PC.' };
    }
    throw e;
  }
}
async function flushQueuePending(session) {
  const items = readQueuePending();
  if (!items.length) return;
  const left = [];
  for (const item of items) {
    try {
      await writeQueueSector(session, item.sectorId, item.operators, item.updatedBy);
      if (item.log) await appendQueueLog(session, item.log);
    } catch (e) {
      left.push(item);
    }
  }
  writeQueuePending(left);
}
async function loadQueueAlertSettings(session) {
  const user = await readDoc(session, 'users', String(session.userId || ''));
  return (user && user.queueAlertSettings) || null;
}
async function saveQueueAlertSettings(session, settings) {
  const res = await panelRequest('write', {
    op: 'set',
    collection: 'users',
    id: String(session.userId || ''),
    data: { queueAlertSettings: settings },
    merge: true,
    dfs_token: session.token,
  });
  if (res.status >= 400) {
    throw new Error((res.json && res.json.message) || 'Não gravei a configuração do toque.');
  }
  return settings;
}
async function queueAction(session, action, sector) {
  const sectorId = sector === 'montante' ? 'montante' : sector === 'media' ? 'media' : 'contas';
  if (!['enter', 'leave', 'pause', 'pass'].includes(action)) {
    throw new Error('Ação inválida.');
  }
  const meId = String(session.userId || '');
  const meName = String(session.name || 'Operador');
  if (!meId) throw new Error('Entre de novo para usar a fila.');
  // Mutação na lista completa do site; a tela recebe só a empresa do escopo.
  let raw;
  try {
    raw = await loadQueueStateRaw(session);
  } catch (e) {
    const cached = readQueueStateCache();
    if (!cached || !cached.ok) throw e;
    raw = { ...cached, offline: true };
  }
  const members = await memberIdsForCompany(session, session.companyId).catch(() => new Set());
  const scoped = await scopeQueueStateToCompany(session, raw);
  let scopedOps = sectorId === 'montante'
    ? (scoped.montante || []).slice()
    : sectorId === 'media'
      ? (scoped.media || scoped.contas || []).slice()
      : (scoped.contas || []).slice();
  const todayStr = localDateString();
  const nowIso = new Date().toISOString();
  let logAction = action;
  let note = '';

  if (action === 'enter') {
    if (scopedOps.some((op) => String(op.userId) === meId)) {
      return { ok: true, already: true, ...scoped };
    }
    scopedOps = insertAtActiveEnd(scopedOps, {
      userId: meId,
      name: meName,
      position: 0,
      active: true,
      lastMovedAt: nowIso,
      enteredAt: nowIso,
      queueDate: todayStr,
    });
    logAction = 'enter';
  } else if (action === 'leave') {
    scopedOps = assignQueuePositions(scopedOps.filter((op) => String(op.userId) !== meId));
    logAction = 'leave';
  } else if (action === 'pause') {
    const idx = scopedOps.findIndex((op) => String(op.userId) === meId);
    if (idx < 0) throw new Error('Você não está nesta fila.');
    const isActive = scopedOps[idx].active !== false;
    if (isActive) {
      scopedOps = sendOperatorToPausedEnd(scopedOps, meId);
      logAction = 'pause';
      note = 'Finalizou turno';
    } else {
      scopedOps = sendOperatorToActiveEnd(scopedOps, meId, { lastMovedAt: nowIso, queueDate: todayStr });
      logAction = 'resume';
      note = 'Voltou ao ativo';
    }
  } else if (action === 'pass') {
    const first = scopedOps.find((op) => op.active !== false);
    if (!first) throw new Error('Não há operadores ativos nesta fila.');
    if (String(first.userId) !== meId) throw new Error('Somente o operador da vez pode avançar a fila.');
    scopedOps = sendOperatorToActiveEnd(scopedOps, meId, { lastMovedAt: nowIso, queueDate: todayStr });
    logAction = 'pass';
  }

  const log = {
    sector: sectorId,
    action: logAction,
    operatorId: meId,
    operatorName: meName,
    actorId: meId,
    actorName: meName,
    note,
  };
  // Preserva quem é de outra empresa no documento global do site.
  const fullSector = sectorId === 'montante'
    ? (raw.montante || [])
    : sectorId === 'media'
      ? (raw.media || raw.contas || [])
      : (raw.contas || []);
  const others = fullSector.filter((op) => !members.has(String((op && op.userId) || '')));
  const ops = assignQueuePositions(scopedOps.concat(others));
  const nextContas = sectorId === 'contas' ? ops : (raw.contas || []);
  const nextMontante = sectorId === 'montante' ? ops : (raw.montante || []);
  const nextMedia = sectorId === 'media' ? ops : (raw.media || []);
  const localState = await scopeQueueStateToCompany(session, queueStateFromOps(session, nextContas, nextMontante, raw, nextMedia));
  writeQueueStateCache(localState);

  try {
    await writeQueueSector(session, sectorId, ops, meName);
    await appendQueueLog(session, log);
    try { await flushQueuePending(session); } catch (e) {}
    return { ok: true, ...(await loadQueueState(session)) };
  } catch (e) {
    const pending = readQueuePending();
    pending.push({
      sectorId,
      operators: ops,
      updatedBy: meName,
      log,
      at: Date.now(),
    });
    writeQueuePending(pending);
    return {
      ok: true,
      offline: true,
      message: 'Site fora do ar — ação ficou neste PC e sobe quando voltar.',
      ...localState,
    };
  }
}

function orderCodeNow() {
  const d = new Date();
  const dateStr = d.getFullYear() + String(d.getMonth() + 1).padStart(2, '0') + String(d.getDate()).padStart(2, '0');
  const suffix = String(Math.floor(1000 + Math.random() * 9000));
  return 'PED-' + dateStr + '-' + suffix;
}
function rangeGroupOf(item) {
  // Espelho da aba Faixas de Depósito: categoria gravada; senão Grupo/Lista/resto no fim do nome.
  const raw = String((item && (item.categoria || item.grupo || item.group)) || '').replace(/\s+/g, ' ').trim();
  const explicit = normalizeCategoryLabel(raw);
  if (explicit) return explicit;
  const nome = String((item && item.nome) || '').trim();
  const fromLista = nome.match(/\s+((?:lista|grupo)\s*\d+)\s*$/i);
  if (fromLista) return normalizeCategoryLabel(fromLista[1]);
  const afterRange = nome.match(/^\d+(?:[.,]\d+)?(?:\s*a\s*\d+(?:[.,]\d+)?)?\s+(.+)$/i);
  if (afterRange) {
    const rest = String(afterRange[1] || '').replace(/\s+/g, ' ').trim();
    if (rest) return normalizeCategoryLabel(rest);
  }
  return '';
}
function montanteGroupOf(item) {
  const raw = String((item && (item.grupo || item.categoria || item.group)) || '').replace(/\s+/g, ' ').trim();
  const explicit = normalizeCategoryLabel(raw);
  if (explicit) return explicit;
  return 'Grupo 01';
}
function cloneContasTemplatesAsMedia(templates) {
  return (Array.isArray(templates) ? templates : [])
    .filter((t) => t && t.kind === 'CONTAS')
    .map((t) => ({
      ...t,
      id: String(t.id || '').replace(/^contas-/, 'media-'),
      kind: 'MEDIA',
      body: String(t.body || '')
        .replace(/--- ORÇAMENTO \(CONTAS\) ---/g, '--- ORÇAMENTO (MÉDIA) ---')
        .replace(/\*ORÇAMENTO CONTAS\*/g, '*ORÇAMENTO MÉDIA*')
        .replace(/\*Orçamento Contas\*/g, '*Orçamento Média*')
        .replace(/Orçamento Contas/g, 'Orçamento Média')
        .replace(/Checklist do orçamento \(Contas\)/g, 'Checklist do orçamento (Média)')
        .replace(/exclusivo — Contas/g, 'exclusivo — Média')
        .replace(/^⚡ Contas:/m, '⚡ Média:'),
    }));
}
function siteBudgetBody(body) {
  return String(body || '').replace(/\\`/g, '`');
}
function loadBudgetTemplatesFile() {
  try {
    const file = path.join(__dirname, 'budget-templates.json');
    if (!fs.existsSync(file)) {
      return { templates: [], defaults: { CONTAS: 'contas-formal', MONTANTE: 'montante-formal', MULTIPLO: 'multi-formal', MEDIA: 'media-formal' } };
    }
    const json = JSON.parse(fs.readFileSync(file, 'utf8'));
    const base = Array.isArray(json.templates) ? json.templates : [];
    const hasMedia = base.some((t) => t && t.kind === 'MEDIA');
    const templates = (hasMedia ? base : base.concat(cloneContasTemplatesAsMedia(base))).map((item) => (
      item && typeof item === 'object' ? { ...item, body: siteBudgetBody(item.body) } : item
    ));
    const defaults = json.defaults && typeof json.defaults === 'object'
      ? Object.assign({ MEDIA: 'media-formal' }, json.defaults)
      : { CONTAS: 'contas-formal', MONTANTE: 'montante-formal', MULTIPLO: 'multi-formal', MEDIA: 'media-formal' };
    return { templates, defaults };
  } catch (err) {
    return { templates: [], defaults: { CONTAS: 'contas-formal', MONTANTE: 'montante-formal', MULTIPLO: 'multi-formal', MEDIA: 'media-formal' } };
  }
}
function parseBudgetDefaults(data, fallbackIds) {
  const empty = {
    messageMontante: '',
    messageContas: '',
    messageMedia: '',
    messageMultiplo: '',
    templateIdContas: fallbackIds.CONTAS || 'contas-formal',
    templateIdMedia: fallbackIds.MEDIA || 'media-formal',
    templateIdMontante: fallbackIds.MONTANTE || 'montante-formal',
    templateIdMultiplo: fallbackIds.MULTIPLO || 'multi-formal',
    templateBodies: {},
  };
  if (!data || typeof data !== 'object') return empty;
  const bodies = {};
  if (data.templateBodies && typeof data.templateBodies === 'object' && !Array.isArray(data.templateBodies)) {
    Object.entries(data.templateBodies).forEach(([key, body]) => {
      if (typeof body === 'string' && body.trim()) bodies[key] = body;
    });
  }
  const pickId = (value, fallback) => {
    const id = typeof value === 'string' ? value.trim() : '';
    if (!id || id === 'contas-classico' || id === 'montante-classico' || id === 'multi-classico') return fallback;
    return id;
  };
  return {
    messageMontante: typeof data.messageMontante === 'string' ? data.messageMontante : '',
    messageContas: typeof data.messageContas === 'string' ? data.messageContas : '',
    messageMedia: typeof data.messageMedia === 'string' ? data.messageMedia : '',
    messageMultiplo: typeof data.messageMultiplo === 'string' ? data.messageMultiplo : '',
    templateIdContas: pickId(data.templateIdContas, empty.templateIdContas),
    templateIdMedia: pickId(data.templateIdMedia, empty.templateIdMedia),
    templateIdMontante: pickId(data.templateIdMontante, empty.templateIdMontante),
    templateIdMultiplo: pickId(data.templateIdMultiplo, empty.templateIdMultiplo),
    templateBodies: bodies,
  };
}
async function listSessionCompanies(session) {
  const token = session.token;
  const role = String(session.role || '');
  const companyDocs = await panelRequest('query', { collection: 'companies', limit: 0, dfs_token: token })
    .then((res) => rowsOf(res))
    .catch(() => []);
  const nameById = new Map();
  companyDocs.forEach((item) => {
    const id = String(item.id || '').trim();
    if (!id) return;
    nameById.set(id, String(item.name || item.nome || id));
  });
  if (role === 'ADM_MASTER') {
    return companyDocs
      .filter((item) => String(item.status || 'active') === 'active')
      .map((item) => ({
        id: String(item.id || ''),
        name: String(item.name || item.nome || item.id || 'Empresa'),
      }))
      .filter((item) => item.id)
      .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
  }
  const map = new Map();
  const links = Array.isArray(session.companyLinks) ? session.companyLinks : [];
  links.forEach((link) => {
    if (!link || !link.companyId) return;
    if (link.status && String(link.status) !== 'active') return;
    const id = String(link.companyId);
    if (!id || map.has(id)) return;
    map.set(id, {
      id,
      name: String(link.companyName || link.name || nameById.get(id) || id),
    });
  });
  const currentId = String(session.companyId || '').trim();
  if (currentId && !map.has(currentId)) {
    map.set(currentId, {
      id: currentId,
      name: String(session.companyName || nameById.get(currentId) || currentId),
    });
  }
  return [...map.values()].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
}
async function setSessionCompany(session, companyId) {
  const id = String(companyId || '').trim();
  if (!id) throw new Error('Selecione uma empresa.');
  if (String(session.role || '') !== 'ADM_MASTER') {
    throw new Error('Só o ADM geral pode trocar a empresa.');
  }
  const lockedToCompany = !!companySlug(String(session.companySlug || readSite().companySlug || readSite().link || ''));
  if (lockedToCompany) {
    throw new Error('Este Registro entrou pelo link da empresa — a empresa fica fixa.');
  }
  const companies = await listSessionCompanies(session);
  const hit = companies.find((item) => item.id === id);
  if (!hit) throw new Error('Empresa não encontrada para esta conta.');
  writeSession({
    ...session,
    companyId: hit.id,
    companyName: hit.name,
  });
  // Troca de empresa: limpa fila e catálogo pra não ficar o perfil da empresa anterior.
  queueMembersCache = { companyId: '', at: 0, ids: null };
  registroCatalogCache.key = '';
  registroCatalogCache.at = 0;
  registroCatalogCache.data = null;
  try { fs.unlinkSync(queueStateFile); } catch (e) {}
  return readSession();
}
const registroCatalogCache = { key: '', at: 0, data: null };
const REGISTRO_CATALOG_MS = 45000;
async function loadRegistroDados(session, force) {
  const companies = await listSessionCompanies(session).catch(() => []);
  let companyId = String(session.companyId || '').trim();
  if (!companyId && companies.length >= 1) {
    companyId = companies[0].id;
    session = applyCompanyContext({
      ...session,
      companyId,
      companyName: companies[0].name,
    }, companyId);
    writeSession(session);
    session = readSession();
  } else if (companyId) {
    // Reaplica vínculo: cargo/perms da empresa (sessão antiga sem isso ficava sem fila/módulos).
    session = applyCompanyContext(session, companyId);
    const hit = companies.find((item) => item.id === companyId);
    if (hit && hit.name && session.companyName !== hit.name) {
      session.companyName = hit.name;
      writeSession(session);
      session = readSession() || session;
    }
    companyId = String(session.companyId || '').trim();
  }
  // Só ADM geral (login sem slug de empresa) escolhe empresa. Login da empresa fica travado.
  const lockedToCompany = !!companySlug(String(session.companySlug || readSite().companySlug || readSite().link || ''));
  const showCompanySelect = String(session.role || '') === 'ADM_MASTER' && !lockedToCompany;
  if (!companyId) {
    const catalogEmpty = loadBudgetTemplatesFile();
    return {
      ok: true,
      needsCompany: true,
      showCompanySelect,
      canRegister: canRegisterOrder(session),
      companies,
      me: {
        id: session.userId || '',
        name: session.name || '',
        role: session.role || '',
        companyId: '',
        companyName: '',
        permissions: Array.isArray(session.permissions) ? session.permissions : [],
      },
      companyName: '',
      ranges: [],
      rates: [],
      rules: [],
      campaigns: [],
      operators: [],
      clients: [],
      pix: [],
      budgetDefaults: parseBudgetDefaults(null, catalogEmpty.defaults || {}),
      budgetTemplates: catalogEmpty.templates || [],
      budgetDefaultIds: catalogEmpty.defaults || {},
      queue: { contas: [], montante: [], media: [] },
    };
  }
  const filters = [{ field: 'companyId', op: '==', value: companyId }];
  const token = session.token;
  const catalogKey = String(token) + '|' + companyId;
  // Lê de novo o perfil da empresa setada. O cache curto só junta pedidos simultâneos.
  if (!force && registroCatalogCache.data && registroCatalogCache.key === catalogKey && (Date.now() - registroCatalogCache.at) < 2500) {
    const freshQueue = await loadQueueState(session).catch(() => ({ ok: false, contas: [], montante: [], media: [] }));
    return {
      ...registroCatalogCache.data,
      queue: {
        contas: Array.isArray(freshQueue.contas) ? freshQueue.contas : [],
        montante: Array.isArray(freshQueue.montante) ? freshQueue.montante : [],
        media: Array.isArray(freshQueue.media) ? freshQueue.media : [],
      },
    };
  }
  const catalog = loadBudgetTemplatesFile();
  const safeQuery = (collection, useCompanyFilter) => panelRequest('query', {
    collection,
    filters: useCompanyFilter ? filters : [],
    limit: 0,
    dfs_token: token,
  }).catch((err) => ({ status: 0, json: { docs: [], _err: String((err && err.message) || err || '') } }));
  // Faixas/taxas primeiro (crítico). Depois o resto — um POST pesado não pode zerar o catálogo.
  const [rangesRes, ratesRes, rulesRes] = await Promise.all([
    safeQuery('calculatorRanges', true),
    safeQuery('calculatorMontanteRates', true),
    safeQuery('calculatorMontanteAccountRules', true),
  ]);
  const [campaignsRes, usersRes, clientsRes, queueState, budgetRes, groupsRes] = await Promise.all([
    safeQuery('campaigns', true),
    // Sem filtro: inclui vínculo só em companyLinks. API já isola por empresa no can_read.
    safeQuery('users', false),
    safeQuery('clients', true),
    loadQueueState(session).catch(() => ({ ok: false, contas: [], montante: [], media: [] })),
    panelRequest('read', { collection: 'settings', id: 'calculator_budget_' + companyId, dfs_token: token }).catch(() => null),
    safeQuery('operationGroups', true),
  ]);
  const sameCompany = (item) => String((item && item.companyId) || '') === companyId;
  let rangeRows = rowsOf(rangesRes).filter(sameCompany);
  // Fallback: se o filtro do servidor veio vazio, tenta a coleção visível ao token e filtra aqui.
  if (!rangeRows.length) {
    const fallback = await safeQuery('calculatorRanges', false);
    rangeRows = rowsOf(fallback).filter(sameCompany);
  }
  const ranges = rangeRows.map((item) => ({
    id: item.id,
    nome: String(item.nome || ''),
    valor: Number(item.valor) || 0,
    categoria: String(item.categoria || item.grupo || item.group || ''),
    grupo: rangeGroupOf(item),
    module: String(item.module || item.modulo || 'contas').toLowerCase() === 'media' || String(item.module || '').toLowerCase() === 'média'
      ? 'media'
      : 'contas',
    somaInicio: item.somaInicio,
    somaFim: item.somaFim,
    order: item.order,
  })).filter((item) => item.nome).sort((a, b) => Number(a.order ?? 9999) - Number(b.order ?? 9999));
  let rateRows = rowsOf(ratesRes).filter(sameCompany);
  if (!rateRows.length) {
    const fallbackRates = await safeQuery('calculatorMontanteRates', false);
    rateRows = rowsOf(fallbackRates).filter(sameCompany);
  }
  const rates = rateRows.map((item) => {
    const taxa = Number(item.taxa) || 0;
    const multiplicador = Number(item.multiplicador) || 0;
    const multLabel = multiplicador.toLocaleString('pt-BR', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
    const taxaLabel = taxa.toLocaleString('pt-BR', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
    const obs = String(item.observacao || '').trim();
    // Sempre monta "1,5 x 15%" pelo multiplicador — label antigo no banco às vezes vinha só "15%".
    const base = multiplicador > 0 ? (multLabel + ' x ' + taxaLabel + '%') : (taxaLabel + '%');
    return {
      id: item.id,
      taxa,
      multiplicador,
      observacao: obs,
      label: obs ? (base + ' · ' + obs) : base,
      grupo: montanteGroupOf(item),
      order: item.order,
    };
  }).sort((a, b) => Number(a.order ?? 9999) - Number(b.order ?? 9999));
  let ruleRows = rowsOf(rulesRes).filter(sameCompany);
  if (!ruleRows.length) {
    const fallbackRules = await safeQuery('calculatorMontanteAccountRules', false);
    ruleRows = rowsOf(fallbackRules).filter(sameCompany);
  }
  const rules = ruleRows.map((item) => ({
    montante: Number(item.montante) || 0,
    qtdContas: Number(item.qtdContas) || 0,
    grupo: montanteGroupOf(item),
  })).filter((item) => item.montante > 0).sort((a, b) => a.montante - b.montante);
  const groupDocs = rowsOf(groupsRes);
  const groupDoc = groupDocs.find((row) => String(row.companyId || row.id || '') === String(companyId)) || groupDocs[0] || null;
  function groupsForSector(sector, fallback) {
    const by = groupDoc && groupDoc.bySector;
    const raw = by && by[sector];
    if (Array.isArray(raw) && raw.length) return raw.map((x) => normalizeCategoryLabel(x)).filter(Boolean);
    if (groupDoc && Array.isArray(groupDoc.groups) && groupDoc.groups.length && !(by && Object.keys(by).length)) {
      return groupDoc.groups.map((x) => normalizeCategoryLabel(x)).filter(Boolean);
    }
    return fallback.slice();
  }
  const groups = {
    contas: groupsForSector('contas', ['Grupo 01', 'Grupo 02', 'Grupo 03']),
    media: groupsForSector('media', ['Grupo 01', 'Grupo 02', 'Grupo 03']),
    montante: groupsForSector('montante', ['Grupo 01', 'Grupo 02']),
  };
  // Query já veio com companyId; doc sem companyId ainda é da empresa (não zerar a campanha).
  let campaignRows = rowsOf(campaignsRes).filter((item) => {
    const cid = String((item && item.companyId) || '').trim();
    return !cid || cid === companyId;
  });
  if (!campaignRows.length) {
    const fallbackCampaigns = await safeQuery('campaigns', false);
    campaignRows = rowsOf(fallbackCampaigns).filter(sameCompany);
  }
  const campaigns = campaignRows.map((item) => ({
    ...item,
    id: item.id,
    companyId,
    status: item.status || '',
    panelKind: item.panelKind || 'dia',
    category: item.category || '',
    startDate: item.startDate || '',
    endDate: item.endDate || '',
    startTime: item.startTime || '',
    endTime: item.endTime || '',
    weekDays: Array.isArray(item.weekDays) ? item.weekDays : [],
    discountContas: item.discountContas,
    discountMontantes: item.discountMontantes,
    discountMedia: item.discountMedia,
    groupDiscounts: Array.isArray(item.groupDiscounts) ? item.groupDiscounts : [],
  }));
  const users = rowsOf(usersRes)
    .filter((user) => userBelongsToCompany(user, companyId))
    .filter((user) => String(user.status || 'active') === 'active');
  const operators = users.filter((user) => {
    const role = effectiveUserRole(user, companyId);
    if (role !== 'OPERADOR' && role !== 'ATENDENTE' && role !== 'GERENTE') return false;
    const perms = effectiveUserPermissions(user, companyId);
    return perms.includes('contas')
      || perms.includes('montante')
      || perms.includes('media')
      || perms.includes('dashboard')
      || role === 'ATENDENTE';
  }).map((user) => ({
    id: user.id,
    name: user.name || user.displayName || user.email || 'Operador',
    role: effectiveUserRole(user, companyId) || 'OPERADOR',
    permissions: effectiveUserPermissions(user, companyId),
  })).sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
  const clients = rowsOf(clientsRes).filter((item) => {
    const cid = String((item && item.companyId) || '').trim();
    return (!cid || cid === companyId) && item.active !== false;
  }).map((item) => ({
    id: item.id,
    name: item.name || '',
    phone: item.phone || '',
    normalizedPhone: String(item.normalizedPhone || item.phone || '').replace(/\D/g, ''),
    pix: item.pix || '',
    notes: item.notes || '',
  })).sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
  const pix = [];
  users.forEach((user) => {
    const keys = Array.isArray(user.pixKeys) ? user.pixKeys : [];
    keys.forEach((key, index) => {
      if (!key || key.active === false) return;
      const chave = String(key.chave || key.key || '').trim();
      if (!chave) return;
      pix.push({
        id: String(key.id || (user.id + '-' + index)),
        userId: String(user.id || ''),
        chave,
        tipo: key.tipoChave || key.tipo || 'Pix',
        banco: key.bancoInstituicao || key.banco || '',
        nome: key.nomeCompleto || key.nome || user.name || '',
        contas: key.exibirContas !== false && (key.contas !== false),
        montante: key.exibirMontante !== false && (key.montante !== false),
        media: key.exibirMedia !== false && (key.media !== false),
      });
    });
  });
  // read settings → { exists, id, data }. Às vezes data vem aninhado.
  let budgetRaw = null;
  if (budgetRes && budgetRes.json) {
    const j = budgetRes.json;
    if (j.data && typeof j.data === 'object') {
      budgetRaw = (j.data.data && typeof j.data.data === 'object' && j.data.templateBodies == null)
        ? j.data.data
        : j.data;
    } else if (j.doc && typeof j.doc === 'object') {
      budgetRaw = j.doc.data || j.doc;
    } else if (j.templateBodies || j.templateIdMontante || j.templateIdContas) {
      budgetRaw = j;
    }
  }
  const budgetDefaults = parseBudgetDefaults(budgetRaw, catalog.defaults || {});
  const liveName = (companies.find((item) => item.id === companyId) || {}).name || '';
  if (liveName && session.companyName !== liveName) {
    writeSession({ ...session, companyName: liveName });
    session = readSession() || session;
  }
  const companyName = liveName || session.companyName || companyId;
  const payload = {
    ok: true,
    needsCompany: false,
    showCompanySelect,
    canRegister: canRegisterOrder(session),
    companies,
    me: {
      id: session.userId || '',
      name: session.name || '',
      role: session.role || '',
      companyId,
      companyName,
      permissions: Array.isArray(session.permissions) ? session.permissions : [],
    },
    companyName,
    ranges,
    groups,
    rates,
    rules,
    campaigns,
    operators,
    clients,
    pix,
    budgetDefaults,
    budgetTemplates: catalog.templates || [],
    budgetDefaultIds: catalog.defaults || {},
    sync: {
      companyId,
      ranges: ranges.length,
      rates: rates.length,
      rules: rules.length,
      operators: operators.length,
      clients: clients.length,
      pix: pix.length,
    },
    queue: {
      contas: Array.isArray(queueState.contas) ? queueState.contas : [],
      montante: Array.isArray(queueState.montante) ? queueState.montante : [],
      media: Array.isArray(queueState.media) ? queueState.media : [],
    },
  };
  registroCatalogCache.key = String(token) + '|' + companyId;
  registroCatalogCache.at = Date.now();
  registroCatalogCache.data = payload;
  return payload;
}
function normalizeCategoryLabel(raw) {
  const text = String(raw || '').replace(/\s+/g, ' ').trim();
  const tagged = text.match(/^(lista|grupo)\s*0*(\d+)$/i);
  if (tagged) {
    const kind = tagged[1].toLowerCase() === 'grupo' ? 'Grupo' : 'Lista';
    return kind + ' ' + tagged[2].padStart(2, '0');
  }
  return text;
}
function sameDepositGroup(a, b) {
  const left = normalizeCategoryLabel(a || '').toLowerCase();
  const right = normalizeCategoryLabel(b || '').toLowerCase();
  if (!left && !right) return true;
  if (!left || !right) return false;
  if (left === right) return true;
  const numA = (left.match(/^(?:grupo|lista)\s+(\d+)$/) || [])[1];
  const numB = (right.match(/^(?:grupo|lista)\s+(\d+)$/) || [])[1];
  return !!(numA && numB && numA === numB);
}
function isAllGroupsLabel(group) {
  const raw = String(group || '').trim().toLowerCase();
  return !raw || raw === 'todos' || raw === 'todos os grupos' || raw === 'all';
}
function ruleIsModule(rule, moduleKey) {
  const raw = String((rule && (rule.module || rule.tipo)) || '').trim().toLowerCase();
  if (moduleKey === 'Contas') return raw === 'contas';
  return raw === 'montantes' || raw === 'montante';
}
function hasMontanteThreshold(montante) {
  const n = Number(montante);
  return Number.isFinite(n) && n > 0;
}
function ruleMatchesMontanteValue(rule, value) {
  if (!hasMontanteThreshold(rule.montante)) return true;
  const x = Number(rule.montante) || 0;
  const cmp = String(rule.montanteCompare || '') === 'abaixo' ? 'abaixo' : 'acima';
  return cmp === 'abaixo' ? value <= x + 1e-9 : value + 1e-9 >= x;
}
function rulesForGroup(rules, groupLabel) {
  const group = normalizeCategoryLabel(groupLabel || '');
  if (group) {
    const exact = rules.filter((r) => !isAllGroupsLabel(r.group || r.grupo) && sameDepositGroup(r.group || r.grupo, group));
    if (exact.length) return exact;
  }
  const all = rules.filter((r) => isAllGroupsLabel(r.group || r.grupo));
  if (all.length) return all;
  if (!group) return rules;
  return [];
}
function pickPercentByThreshold(scoped, value) {
  const withThreshold = scoped.filter((r) => hasMontanteThreshold(r.montante));
  const withoutThreshold = scoped.filter((r) => !hasMontanteThreshold(r.montante));
  const n = Number(value);
  if (Number.isFinite(n) && n > 0 && withThreshold.length) {
    const matched = withThreshold.filter((r) => ruleMatchesMontanteValue(r, n));
    if (matched.length) {
      matched.sort((a, b) => {
        const da = Math.abs((Number(a.montante) || 0) - n);
        const db = Math.abs((Number(b.montante) || 0) - n);
        if (da !== db) return da - db;
        return (Number(b.percent) || 0) - (Number(a.percent) || 0);
      });
      return Number(matched[0].percent) || 0;
    }
  }
  if (withoutThreshold.length) return Number(withoutThreshold[0].percent) || 0;
  if (withThreshold.length) return Math.max(0, ...withThreshold.map((r) => Number(r.percent) || 0));
  return Number(scoped[0] && scoped[0].percent) || 0;
}
/** Espelho de src/utils/campaignDiscount.ts — desconto por grupo / limiar. */
function campaignDiscountPercent(campaigns, module, grupo, montanteValue, qtd) {
  const list = Array.isArray(campaigns) ? campaigns : [];
  const day = new Date().toISOString().slice(0, 10);
  const active = list.find((item) => {
    if (!item) return false;
    const st = String(item.status || '').toLowerCase();
    if (st === 'inactive' || st === 'inativa' || st === 'encerrada' || st === 'pausada') return false;
    if (item.startDate && day < String(item.startDate).slice(0, 10)) return false;
    if (item.endDate && day > String(item.endDate).slice(0, 10)) return false;
    return true;
  });
  if (!active) return null;
  const moduleKey = module === 'contas' ? 'Contas' : 'Montantes';
  const rules = (Array.isArray(active.groupDiscounts) ? active.groupDiscounts : []).filter((r) => ruleIsModule(r, moduleKey));
  if (!rules.length) {
    if (module === 'contas' && active.discountContas != null) return Number(active.discountContas) || 0;
    if (module === 'montante' && active.discountMontantes != null) return Number(active.discountMontantes) || 0;
    return null;
  }
  const scoped = rulesForGroup(rules, grupo);
  if (!scoped.length) return 0;
  if (module === 'contas') return pickPercentByThreshold(scoped, qtd);
  return pickPercentByThreshold(scoped, montanteValue);
}
function qtdFromMontante(value, rules, grupo) {
  const num = Number(String(value != null ? value : '').replace(',', '.')) || 0;
  if (!(num > 0)) return 0;
  const target = String(grupo || 'Grupo 01');
  const all = Array.isArray(rules) ? rules : [];
  let list = all.filter((rule) => String(rule.grupo || 'Grupo 01') === target);
  if (!list.length && target !== 'Grupo 01') {
    list = all.filter((rule) => String(rule.grupo || 'Grupo 01') === 'Grupo 01');
  }
  if (!list.length) list = all;
  const sorted = list.slice().sort((a, b) => (Number(a.montante) || 0) - (Number(b.montante) || 0));
  let matched = null;
  for (let i = 0; i < sorted.length; i++) {
    if (num + 1e-9 >= (Number(sorted[i].montante) || 0)) matched = sorted[i];
    else break;
  }
  if (!matched) return 0;
  const last = sorted[sorted.length - 1];
  if (num <= (Number(last.montante) || 0) + 1e-9) {
    return Math.max(0, Math.floor(Number(matched.qtdContas) || 0));
  }
  if (sorted.length < 2) return Math.max(0, Math.floor(Number(last.qtdContas) || 0));
  const prev = sorted[sorted.length - 2];
  const deltaM = (Number(last.montante) || 0) - (Number(prev.montante) || 0);
  const deltaQ = (Number(last.qtdContas) || 0) - (Number(prev.qtdContas) || 0);
  if (!(deltaM > 0)) return Math.max(0, Math.floor(Number(last.qtdContas) || 0));
  const extraSteps = Math.floor((num - (Number(last.montante) || 0)) / deltaM);
  const qStep = deltaQ === 0 ? 1 : deltaQ;
  return Math.max(0, Math.floor((Number(last.qtdContas) || 0) + extraSteps * qStep));
}
/** Igual ao site: designar qualquer ativo da fila manda essa pessoa para o fim dos ativos.
 * Mult Serviço: passBothQueues manda para o fim de Contas e Montante. */
async function skipDesignatedOperatorTurn(session, order, body = {}) {
  const operatorId = String((order && order.assignedOperatorId) || '').trim();
  if (!operatorId) return;
  const sectors = body.passBothQueues
    ? ['contas', 'montante']
    : [order.type === 'montante' ? 'montante' : order.type === 'media' ? 'media' : 'contas'];
  for (const sectorId of sectors) {
    try {
      const state = await loadQueueState(session);
      let ops = (sectorId === 'montante'
        ? state.montante
        : sectorId === 'media'
          ? (state.media || state.contas)
          : state.contas) || [];
      ops = ops.slice();
      const positioned = assignQueuePositions(ops);
      const mine = positioned.find((op) => String(op.userId) === operatorId);
      if (!mine || mine.active === false) continue;
      const activeCount = positioned.filter((op) => op.active !== false).length;
      if (activeCount < 2) continue;
      const nowIso = new Date().toISOString();
      const next = sendOperatorToActiveEnd(positioned, operatorId, {
        lastMovedAt: nowIso,
        queueDate: localDateString(),
      });
      await writeQueueSector(session, sectorId, next, order.assignedOperatorName || session.name || 'Sistema');
      try {
        await appendQueueLog(session, {
          sector: sectorId,
          action: 'pass',
          operatorId,
          operatorName: order.assignedOperatorName || 'Operador',
          actorId: session.userId || '',
          actorName: session.name || '',
          note: (body.passBothQueues ? 'Mult Serviço: vez passada nas duas filas · ' : 'Vez passada ao designar pedido ')
            + (order.orderCode || ''),
        });
      } catch (e) { /* log opcional */ }
    } catch (e) { /* fila ocupada / offline — pedido já gravou */ }
  }
}

function normClientText(text) {
  return String(text || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
}

/** Busca no site (POST clients/search): nome, telefone ou nº do cliente. Até 20 por vez. */
async function searchSiteClients(session, companyId, q, limit) {
  const res = await panelRequest('clients/search', {
    companyId,
    q: String(q || '').trim(),
    limit: Math.max(1, Math.min(20, Number(limit) || 12)),
    dfs_token: session.token,
  });
  const json = (res && res.json) || {};
  if (!res || res.status >= 400 || json.ok === false) {
    throw new Error(json.message || ('HTTP ' + ((res && res.status) || '?')));
  }
  return Array.isArray(json.clients) ? json.clients : [];
}

/**
 * Igual ao modal de pedido do site: cliente já cadastrado (por telefone ou nome) é reaproveitado;
 * cliente novo é cadastrado no banco de clientes do site. Nunca derruba o pedido.
 */
async function resolveOrderClient(session, companyId, clientName, phone, givenId) {
  if (givenId) return { id: String(givenId), created: false };
  const name = String(clientName || '').trim();
  if (!name) return { id: null, created: false };
  const normName = normClientText(name);
  const phoneDigits = String(phone || '').replace(/\D/g, '');
  try {
    if (phoneDigits.length >= 8) {
      const byPhone = await searchSiteClients(session, companyId, phoneDigits, 20);
      const hit = byPhone.find((c) => String(c.normalizedPhone || '').replace(/\D/g, '') === phoneDigits);
      if (hit && hit.id) return { id: String(hit.id), created: false };
    }
    const byName = await searchSiteClients(session, companyId, name, 20);
    const sameName = byName.find((c) => normClientText(c.name) === normName);
    if (sameName && sameName.id) return { id: String(sameName.id), created: false };
  } catch (e) {
    // Busca falhou: não cria às cegas (evita duplicar). O pedido segue sem vínculo.
    return { id: null, created: false, error: String((e && e.message) || e || 'busca falhou') };
  }
  try {
    const nowIso = new Date().toISOString();
    const res = await panelRequest('write', {
      op: 'create',
      collection: 'clients',
      data: {
        name,
        normalizedName: normName,
        phone: String(phone || '').trim(),
        normalizedPhone: phoneDigits,
        companyId,
        createdAt: nowIso,
        updatedAt: nowIso,
        createdBy: session.userId || '',
        lastUsedAt: nowIso,
        usageCount: 1,
        active: true,
      },
      dfs_token: session.token,
    });
    const json = (res && res.json) || {};
    const id = String(json.id || (json.data && json.data.id) || (json.doc && json.doc.id) || '').trim();
    if (!res || res.status >= 400 || json.error || !id) {
      return { id: null, created: false, error: json.message || ('HTTP ' + ((res && res.status) || '?')) };
    }
    return { id, created: true };
  } catch (e) {
    return { id: null, created: false, error: String((e && e.message) || e || 'cadastro falhou') };
  }
}

async function createRegisteredOrder(session, body) {
  const companyIdEarly = String(session.companyId || '').trim();
  if (companyIdEarly) {
    session = applyCompanyContext(session, companyIdEarly);
    writeSession(session);
    session = readSession();
  }
  if (!canRegisterOrder(session)) {
    throw new Error('Sem permissão para registrar pedidos. Fale com o administrador da empresa e peça a liberação.');
  }
  const companyId = String(session.companyId || '').trim();
  if (!companyId) throw new Error('Entre na empresa para registrar o pedido.');
  const type = body.type === 'montante' ? 'montante' : body.type === 'media' ? 'media' : 'contas';
  const clientName = String(body.clientName || '').trim();
  if (!clientName) throw new Error('Informe o nome do cliente.');
  const qtd = Math.max(1, Math.round(Number(body.qtdContas) || 1));
  const valorPorConta = Number(body.valorPorConta) || 0;
  const valorMontante = Number(body.valorMontante) || 0;
  const taxa = Number(body.taxa) || 0;
  const qtyMontante = Math.max(1, Math.round(Number(body.quantidadeMontante) || qtdFromMontante(valorMontante, [], body.grupo) || 1));
  let discountPercentage = Number(String(body.discountPercentage ?? '0').replace(',', '.'));
  if (!Number.isFinite(discountPercentage) || discountPercentage < 0) throw new Error('Informe um percentual numérico válido.');
  if (discountPercentage > 100) throw new Error('O desconto não pode ser superior a 100%.');
  discountPercentage = Math.round(discountPercentage * 100) / 100;
  // Mesma conta do OrderRegistrationModal do site.
  let subtotal = 0;
  if (type === 'contas' || type === 'media') subtotal = Math.round(qtd * valorPorConta * 100) / 100;
  else subtotal = Math.round(valorMontante * (taxa / 100) * 100) / 100;
  const discountAmount = Math.round(((subtotal * discountPercentage) / 100) * 100) / 100;
  const computedFinal = Math.max(0, Math.round((subtotal - discountAmount) * 100) / 100);
  // Site 1.4.23+: Promoção no Repasse Blogueira — se marcada, finalAmount/blogger usam o valor editado.
  const promocao = !!body.promocao;
  const blogger = promocao && body.blogger != null
    ? Math.max(0, Math.round((Number(body.blogger) || 0) * 100) / 100)
    : computedFinal;
  const finalAmount = blogger;
  const assignedOperatorId = String(body.assignedOperatorId || '').trim();
  const assignedOperatorName = String(body.assignedOperatorName || '').trim();
  const now = new Date().toISOString();
  let createdAt = now;
  if (body.day === 'ontem') {
    const d = new Date();
    d.setDate(d.getDate() - 1);
    createdAt = d.toISOString();
  }
  const noteImages = Array.isArray(body.noteImages)
    ? body.noteImages.filter((item) => typeof item === 'string' && item.indexOf('data:image/') === 0).slice(0, 4)
    : [];
  // Cliente: reaproveita o cadastrado (telefone/nome) ou cadastra o novo no site, como o modal do site.
  const client = await resolveOrderClient(session, companyId, clientName, body.phone, body.clientId);
  const payload = {
    orderCode: orderCodeNow(),
    type,
    status: assignedOperatorId ? 'Designado' : 'Aguardando operador',
    clientId: client.id || null,
    clientName,
    phone: String(body.phone || '').trim(),
    companyId,
    companyName: session.companyName || 'Empresa',
    priority: 'Normal',
    pixReceivedBy: String(body.pixReceivedBy || '').trim(),
    links: String(body.links || '').trim(),
    notes: String(body.notes || '').trim(),
    // Prints ficam só em orderImages (base64 no pedido estoura a lista da Fila no site).
    noteImages: [],
    assignedOperatorId: assignedOperatorId || null,
    assignedOperatorName: assignedOperatorId ? (assignedOperatorName || null) : null,
    assignedAt: assignedOperatorId ? now : null,
    assignmentAccepted: assignedOperatorId ? false : true,
    registeredBy: session.userId || '',
    registeredByName: session.name || '',
    registeredByRole: session.role || 'OPERADOR',
    createdAt,
    updatedAt: now,
    originalAmount: subtotal,
    discountPercentage,
    discountAmount,
    finalAmount,
    totalValue: finalAmount,
    blogger,
    promocao,
    version: 1,
    accountData: (type === 'contas' || type === 'media') ? {
      grupo: String(body.grupo || 'Grupo 01'),
      faixaDeposito: String(body.faixaDeposito || ''),
      qtdContas: qtd,
      valorPorConta,
      subtotal,
      originalAmount: subtotal,
      discountPercentage,
      discountAmount,
      finalAmount,
      deposit: finalAmount,
      blogger,
    } : null,
    amountData: type === 'montante' ? {
      grupo: String(body.grupo || 'Grupo 01'),
      valorMontante,
      quantidade: qtyMontante,
      rollover: String(body.rollover || ''),
      taxa,
      subtotal,
      originalAmount: subtotal,
      discountPercentage,
      discountAmount,
      finalAmount,
      deposit: valorMontante,
      blogger,
      aposta: Number(body.aposta) || 0,
    } : null,
  };
  const created = await panelRequest('write', {
    op: 'create',
    collection: 'orders',
    data: payload,
    dfs_token: session.token,
  });
  const json = (created && created.json) || {};
  const id = String(json.id || (json.data && json.data.id) || (json.doc && json.doc.id) || '').trim();
  if (!created || created.status >= 400) throw new Error(json.message || 'Não registrei o pedido.');
  if (!id) throw new Error('O painel não confirmou o ID do pedido. Nada foi marcado como enviado.');
  if (!payload.orderCode) throw new Error('Falha ao gerar o código do pedido.');
  const order = { id, ...payload };
  // A Fila lê prints em orderImages (não no campo noteImages do pedido).
  if (noteImages.length) {
    for (let i = 0; i < noteImages.length; i++) {
      let imgRes;
      try {
        imgRes = await panelRequest('write', {
          op: 'create',
          collection: 'orderImages',
          data: {
            orderId: id,
            orderCode: payload.orderCode,
            companyId,
            dataUrl: noteImages[i],
            index: i,
            createdAt: now,
            registeredBy: session.userId || '',
          },
          dfs_token: session.token,
        });
      } catch (imgErr) {
        throw new Error('Pedido ' + payload.orderCode + ' gravou, mas a imagem ' + (i + 1) + ' não: ' + (imgErr.message || 'erro') + '.');
      }
      const imgJson = (imgRes && imgRes.json) || {};
      const imgOk = imgRes && imgRes.status < 400 && imgJson && !imgJson.error && (imgJson.id || (imgJson.data && imgJson.id !== false));
      if (!imgOk) {
        const msg = (imgJson && (imgJson.message || (imgJson.error && imgJson.error.message))) || ('HTTP ' + ((imgRes && imgRes.status) || '?'));
        throw new Error('Pedido ' + payload.orderCode + ' gravou, mas a imagem ' + (i + 1) + ' não: ' + msg + '.');
      }
    }
  }
  const moneyFmt = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(discountAmount);
  const discountNote = discountPercentage > 0
    ? (' Pedido registrado com desconto de ' + discountPercentage + '% — ' + moneyFmt + ' de desconto.')
    : '';
  await addHistory(session, order, 'Pedido registrado', (
    assignedOperatorName
      ? ('Pedido registrado por ' + (session.name || 'atendente') + ' e designado para ' + assignedOperatorName + '.')
      : ('Pedido registrado por ' + (session.name || 'atendente') + ' na fila global.')
  ) + discountNote);
  if (assignedOperatorId) {
    try {
      await panelRequest('write', {
        op: 'set',
        collection: 'orderAlerts',
        id: assignedOperatorId,
        merge: true,
        data: {
          orderId: id,
          companyId,
          operatorId: assignedOperatorId,
          active: true,
          updatedAt: now,
        },
        dfs_token: session.token,
      });
    } catch (e) { /* aviso é opcional */ }
    // Lote de vários pedidos: o cliente manda skipQueuePass nos primeiros; só o último mexe na fila.
    // Mult Serviço: passBothQueues no 1º pedido manda o designado ao fim de Contas e Montante.
    if (!body.skipQueuePass) {
      await skipDesignatedOperatorTurn(session, order, body);
    }
  }
  return {
    ok: true,
    id,
    orderCode: payload.orderCode,
    order: publicOrder(order),
    clientId: client.id || null,
    clientCreated: !!client.created,
    clientWarn: client.id ? '' : (client.error || ''),
  };
}

const server = http.createServer((req, res) => {
  const rawUrl = String(req.url || '/');
  const splitAt = rawUrl.indexOf('?');
  const url = splitAt >= 0 ? rawUrl.slice(0, splitAt) : rawUrl;
  const query = new URLSearchParams(splitAt >= 0 ? rawUrl.slice(splitAt + 1) : '');
  if (url === '/app/health') {
    sendJson(res, 200, { ok: true });
    return;
  }
  if (url === '/pdf.min.js' || url === '/pdf.worker.min.js') {
    const nome = url.slice(1);
    const arquivo = [path.join(codeDir, nome), path.join(installDir, nome)].find((file) => fs.existsSync(file));
    if (!arquivo) { res.writeHead(404); res.end(nome); return; }
    res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(fs.readFileSync(arquivo));
    return;
  }
  if (url === '/' || url === '/pedidos.html') {
    if (!htmlFile) {
      res.writeHead(404);
      res.end('pedidos.html');
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(fs.readFileSync(htmlFile));
    return;
  }
  if ((url === '/registro' || url === '/registro.html') && req.method === 'GET') {
    if (!fs.existsSync(registroHtmlFile)) { res.writeHead(404); res.end('registro.html'); return; }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(fs.readFileSync(registroHtmlFile));
    return;
  }
  if ((url === '/registro-login' || url === '/registro-login.html') && req.method === 'GET') {
    if (!fs.existsSync(registroLoginHtmlFile)) {
      res.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end('<!doctype html><meta charset="utf-8"><title>Login</title><body style="margin:0;background:#09090b;color:#f4f4f5;font-family:Segoe UI,sans-serif;display:grid;place-items:center;min-height:100vh"><p>Atualize o Registro Central (falta a tela de login).</p></body>');
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(fs.readFileSync(registroLoginHtmlFile));
    return;
  }
  if ((url === '/registro-link' || url === '/registro-link.html') && req.method === 'GET') {
    if (!fs.existsSync(registroLinkHtmlFile)) {
      res.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end('<!doctype html><meta charset="utf-8"><title>Link</title><body style="margin:0;background:#09090b;color:#f4f4f5;font-family:Segoe UI,sans-serif;display:grid;place-items:center;min-height:100vh"><p>Atualize o Registro Central (falta a tela do link).</p></body>');
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(fs.readFileSync(registroLinkHtmlFile));
    return;
  }
  if ((url === '/registro/site-info' || url === '/pedidos/site-info') && req.method === 'GET') {
    const site = readSite();
    const saveLink = !!(site.saveLink || site.loginReady);
    sendJson(res, 200, {
      ok: true,
      origin: String(site.origin || ''),
      link: saveLink ? String(site.link || '') : '',
      companySlug: saveLink ? companySlug(String(site.companySlug || site.link || '')) : '',
      loginReady: !!site.loginReady,
      saveLink,
    });
    return;
  }
  if ((url === '/registro/site-link' || url === '/pedidos/site-link') && req.method === 'POST') {
    readBody(req).then((body) => {
      const raw = String((body && body.link) || '').trim();
      const saveLink = !!(body && (body.save === true || body.save === 1 || body.save === '1' || body.save === 'true'));
      let origin = readOrigin() || 'https://elitecpasystem.digital';
      try {
        const u = new URL(raw);
        if (u.protocol === 'http:' || u.protocol === 'https:') origin = u.origin;
      } catch (e) { /* slug ou caminho relativo */ }
      let slug = '';
      const m = raw.match(/login\/([^/?#\s]+)/i);
      if (m && m[1]) slug = companySlug(decodeURIComponent(m[1]));
      else if (raw
        && raw.indexOf('://') < 0
        && raw.toLowerCase().indexOf('#/login') < 0
        && raw.toLowerCase() !== 'login') {
        slug = companySlug(raw);
      }
      if (slug === 'login') slug = '';
      const keepOrigin = String(origin || 'https://elitecpasystem.digital').replace(/\/+$/, '');
      const link = slug ? (keepOrigin + '/#/login/' + slug) : (keepOrigin + '/#/login');
      try {
        fs.mkdirSync(dataDir, { recursive: true });
        fs.writeFileSync(siteFile, JSON.stringify({
          origin: keepOrigin,
          link,
          companySlug: slug,
          saveLink,
          loginReady: saveLink,
        }));
      } catch (e) {
        sendJson(res, 500, { ok: false, message: 'Não gravei o link neste PC.' });
        return;
      }
      sendJson(res, 200, { ok: true, origin: keepOrigin, link, companySlug: slug, saveLink });
    }).catch(() => sendJson(res, 400, { ok: false, message: 'Não li o link.' }));
    return;
  }
  if ((url === '/registro/login-info' || url === '/pedidos/login-info') && req.method === 'GET') {
    const site = readSite();
    const session = readSession();
    sendJson(res, 200, {
      ok: true,
      companySlug: companySlug(String(site.companySlug || site.link || '')),
      email: session && session.email ? String(session.email) : '',
    });
    return;
  }
  if ((url === '/pedidos-login' || url === '/pedidos-login.html') && req.method === 'GET') {
    if (!fs.existsSync(pedidosLoginHtmlFile)) {
      res.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end('<!doctype html><meta charset="utf-8"><title>Login</title><body style="margin:0;background:#09090b;color:#f4f4f5;font-family:Segoe UI,sans-serif;display:grid;place-items:center;min-height:100vh"><p>Atualize a Fila de Pedidos (falta a tela de login).</p></body>');
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(fs.readFileSync(pedidosLoginHtmlFile));
    return;
  }
  if ((url === '/pedidos-link' || url === '/pedidos-link.html') && req.method === 'GET') {
    if (!fs.existsSync(pedidosLinkHtmlFile)) {
      res.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end('<!doctype html><meta charset="utf-8"><title>Link</title><body style="margin:0;background:#09090b;color:#f4f4f5;font-family:Segoe UI,sans-serif;display:grid;place-items:center;min-height:100vh"><p>Atualize a Fila de Pedidos (falta a tela do link).</p></body>');
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(fs.readFileSync(pedidosLinkHtmlFile));
    return;
  }
  if (url === '/pedidos/login' && req.method === 'POST') {
    readBody(req).then(async (body) => {
      const email = String((body && body.email) || '').trim();
      const password = String((body && body.password) || '');
      const site = readSite();
      const slug = companySlug(String(site.companySlug || site.link || ''));
      if (!email || !password) {
        sendJson(res, 400, { ok: false, message: 'Informe e-mail e senha.' });
        return;
      }
      try {
        const loginRes = await panelRequest('auth/login', {
          email,
          password,
          companySlug: slug,
          desktopApp: true,
        });
        const json = loginRes.json || {};
        if (json.error) {
          const msg = (json.error && json.error.message) || 'E-mail ou senha inválidos.';
          sendJson(res, json.error.status || 401, { ok: false, message: msg });
          return;
        }
        const token = String(json.token || (json.data && json.data.token) || '').trim();
        if (!token) {
          sendJson(res, 401, { ok: false, message: 'A sessão do painel não veio.' });
          return;
        }
        const session = await adoptPanelToken(token);
        sendJson(res, 200, {
          ok: true,
          name: session.name || '',
          role: session.role || '',
          companyId: session.companyId || '',
          companyName: session.companyName || '',
          canRegister: canRegisterOrder(session),
        });
      } catch (err) {
        sendJson(res, 401, { ok: false, message: err.message || 'Não entrei.' });
      }
    }).catch(() => sendJson(res, 400, { ok: false, message: 'Não li o login.' }));
    return;
  }
  if ((url === '/calc' || url === '/calc.html') && req.method === 'GET') {
    if (!fs.existsSync(calcHtmlFile)) { res.writeHead(404); res.end('calc.html'); return; }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(fs.readFileSync(calcHtmlFile));
    return;
  }
  if (url === '/registro/dados' && req.method === 'GET') {
    const session = readSession();
    if (!session || !session.token) {
      sendJson(res, 200, { ok: false, message: 'Entre na empresa para registrar pedidos.' });
      return;
    }
    if (isRegistroApp() && !canRegisterOrder(session)) {
      sendJson(res, 200, registroDeniedPayload(session));
      return;
    }
    loadRegistroDados(session)
      .then((data) => sendJson(res, 200, data))
      .catch((err) => sendJson(res, 200, { ok: false, message: err.message || 'Não li os dados do registro.' }));
    return;
  }
  if (url === '/registro/clientes' && req.method === 'GET') {
    const session = readSession();
    if (!session || !session.token) {
      sendJson(res, 200, { ok: false, clients: [], message: 'Entre na empresa.' });
      return;
    }
    const q = String(query.get('q') || '').trim();
    const companyId = String(session.companyId || '').trim();
    if (!q || !companyId) {
      sendJson(res, 200, { ok: true, clients: [] });
      return;
    }
    searchSiteClients(session, companyId, q, 20)
      .then((clients) => sendJson(res, 200, {
        ok: true,
        clients: clients.map((c) => ({
          id: String(c.id || ''),
          name: c.name || '',
          phone: c.phone || '',
          normalizedPhone: String(c.normalizedPhone || c.phone || '').replace(/\D/g, ''),
          pix: c.pix || '',
          publicId: c.publicId || '',
        })),
      }))
      .catch((err) => sendJson(res, 200, { ok: false, clients: [], message: (err && err.message) || 'Busca falhou.' }));
    return;
  }
  if (url === '/registro/empresa' && req.method === 'POST') {
    const session = readSession();
    if (!session || !session.token) {
      sendJson(res, 200, { ok: false, message: 'Entre na empresa para registrar pedidos.' });
      return;
    }
    readBody(req).then(async (body) => {
      const next = await setSessionCompany(session, body && body.companyId);
      const data = await loadRegistroDados(next, true);
      return data;
    })
      .then((data) => sendJson(res, 200, data))
      .catch((err) => sendJson(res, 200, { ok: false, message: err.message || 'Não troquei a empresa.' }));
    return;
  }
  if (url === '/registro/criar' && req.method === 'POST') {
    const session = readSession();
    if (!session || !session.token) {
      sendJson(res, 200, { ok: false, message: 'Entre na empresa para registrar o pedido.' });
      return;
    }
    readBody(req).then((body) => createRegisteredOrder(session, body || {}))
      .then((result) => sendJson(res, 200, result))
      .catch((err) => sendJson(res, 200, { ok: false, message: err.message || 'Não registrei o pedido.' }));
    return;
  }
  if (url === '/pedidos/empresa' && req.method === 'POST') {
    const session = readSession();
    if (!session || !session.token) {
      sendJson(res, 200, { ok: false, message: 'Entre na empresa para ver os pedidos.' });
      return;
    }
    readBody(req).then(async (body) => {
      const next = await setSessionCompany(session, body && body.companyId);
      const companies = await listSessionCompanies(next).catch(() => []);
      const lockedToCompany = !!companySlug(String(next.companySlug || readSite().companySlug || readSite().link || ''));
      return {
        ok: true,
        companyName: next.companyName || '',
        showCompanySelect: String(next.role || '') === 'ADM_MASTER' && !lockedToCompany,
        companies,
        me: {
          id: next.userId || '',
          name: next.name || '',
          role: next.role || '',
          companyId: next.companyId || '',
          companyName: next.companyName || '',
          permissions: Array.isArray(next.permissions) ? next.permissions : [],
        },
      };
    })
      .then((data) => sendJson(res, 200, data))
      .catch((err) => sendJson(res, 200, { ok: false, message: err.message || 'Não troquei a empresa.' }));
    return;
  }
  if (url === '/pedidos' && req.method === 'GET') {
    let session = readSession();
    if (!session) {
      sendJson(res, 200, { ok: false, message: 'Entre na empresa para ver os pedidos.' });
      return;
    }
    const period = String(query.get('period') || 'hoje');
    const bounds = periodDateBounds(period);
    (async () => {
      let companyId = String(session.companyId || '').trim();
      const lockedToCompany = !!companySlug(String(session.companySlug || readSite().companySlug || readSite().link || ''));
      const showCompanySelect = String(session.role || '') === 'ADM_MASTER' && !lockedToCompany;
      const companies = await listSessionCompanies(session).catch(() => []);
      // ADM sem empresa na sessão: escolhe a 1ª (como o Registro), pra fila/números não ficarem vazios.
      if (!companyId && showCompanySelect && companies.length >= 1) {
        const preferred = companies.find((item) => /principal/i.test(String(item.name || ''))) || companies[0];
        companyId = String(preferred.id || '').trim();
        if (companyId) {
          writeSession({
            ...session,
            companyId,
            companyName: preferred.name || companyId,
          });
          queueMembersCache = { companyId: '', at: 0, ids: null };
          try { fs.unlinkSync(queueStateFile); } catch (e) {}
          session = readSession() || session;
          companyId = String(session.companyId || companyId).trim();
        }
      }
      const orderFilters = [];
      if (companyId) orderFilters.push({ field: 'companyId', op: '==', value: companyId });
      // Sem filtro o site corta em ~220 ids recentes; limit 800 cobre o período da Fila.
      const ordersResult = await panelRequest('query', {
        collection: 'orders',
        filters: orderFilters,
        limit: 800,
        dfs_token: session.token,
      });
      let orders = rowsOf(ordersResult);
      if (String(session.role || '') === 'ADM_MASTER') {
        if (companyId) {
          orders = orders.filter((order) => String(order.companyId || '') === companyId);
        } else {
          orders = [];
        }
      } else if (companyId) {
        orders = orders.filter((order) => String(order.companyId || '') === companyId);
      } else {
        orders = [];
      }
      orders = orders.filter((order) => canSeeOrder(session, order));
      // Topo (lucro) = operações do período no site; lista = pedidos do mesmo recorte.
      const financeSig = ordersFinanceSig(orders) + '|' + bounds.from + '|' + bounds.to;
      const forceOps = financeSig !== opsOrdersSig;
      const opsRows = await loadOpsCache(session, forceOps, bounds).catch(() => []);
      opsOrdersSig = financeSig;
      const expenseRows = await loadExpensesForPeriod(session, bounds).catch(() => []);
      await copySaquesFromOperations(session, orders);
      await promoteFinalizedWithSaque(session, orders, opsCache.raw).catch(() => 0);
      orders.sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
      const liveCompany = (companies.find((item) => item.id === companyId) || {}).name || '';
      if (liveCompany && session.companyName !== liveCompany) {
        writeSession({ ...session, companyName: liveCompany });
        session = readSession() || session;
      }
      const companyName = liveCompany || session.companyName || '';
      sendJson(res, 200, {
        ok: true,
        period,
        from: bounds.from,
        to: bounds.to,
        companyName,
        showCompanySelect,
        companies,
        me: {
          id: session.userId || '',
          name: session.name || '',
          role: session.role || '',
          email: session.email || '',
          companyId: session.companyId || '',
          companyName,
          permissions: Array.isArray(session.permissions) ? session.permissions : [],
        },
        orders: orders.map(publicOrder),
        // Topo = mesma base da Dashboard (ops do período + despesas).
        operations: dashboardOpsForSession(session, opsRows),
        expenses: dashboardExpensesForSession(session, expenseRows),
      });
    })().catch((err) => sendJson(res, 200, { ok: false, message: err.message || 'Não li os pedidos.' }));
    return;
  }
  if (url === '/pedidos/aceitar' && req.method === 'POST') {
    const session = readSession();
    if (!session) {
      sendJson(res, 200, { ok: false, message: 'Entre na empresa para aceitar o pedido.' });
      return;
    }
    readBody(req).then((body) => acceptDesignated(session, String(body.id || ''), {
      claim: body.claim === true,
      takeOver: body.takeOver === true,
    }))
      .then((result) => sendJson(res, 200, result))
      .catch((err) => sendJson(res, 200, { ok: false, message: err.message || 'Não foi possível aceitar o pedido.' }));
    return;
  }
  if (url === '/pedidos/modulo' && req.method === 'POST') {
    const session = readSession();
    if (!session) { sendJson(res, 200, { ok: false, message: 'Entre na empresa para marcar o pedido.' }); return; }
    readBody(req).then((body) => toggleModule(session, String(body.id || ''), String(body.module || '')))
      .then((result) => sendJson(res, 200, result))
      .catch((err) => sendJson(res, 200, { ok: false, message: err.message || 'Não foi possível marcar o módulo.' }));
    return;
  }
  if (url === '/pedidos/saque' && req.method === 'POST') {
    const session = readSession();
    if (!session) { sendJson(res, 200, { ok: false, message: 'Entre na empresa para lançar o saque.' }); return; }
    readBody(req).then((body) => storeSaque(session, String(body.id || ''), body.values))
      .then((result) => sendJson(res, 200, result))
      .catch((err) => sendJson(res, 200, { ok: false, message: err.message || 'Não foi possível lançar o saque.' }));
    return;
  }
  if (url === '/pedidos/concluir' && req.method === 'POST') {
    const session = readSession();
    if (!session) { sendJson(res, 200, { ok: false, message: 'Entre na empresa para concluir o pedido.' }); return; }
    readBody(req).then((body) => concludeOrder(session, String(body.id || ''), body.values))
      .then((result) => sendJson(res, 200, result))
      .catch((err) => sendJson(res, 200, { ok: false, message: err.message || 'Não foi possível concluir o pedido.' }));
    return;
  }
  if (url === '/pedidos/finalizar' && req.method === 'POST') {
    const session = readSession();
    if (!session) { sendJson(res, 200, { ok: false, message: 'Entre na empresa para finalizar o pedido.' }); return; }
    readBody(req).then((body) => finishOrder(session, String(body.id || ''), body.done === true))
      .then((result) => sendJson(res, 200, result))
      .catch((err) => sendJson(res, 200, { ok: false, message: err.message || 'Não foi possível atualizar o pedido.' }));
    return;
  }
  if (url === '/pedidos/acao' && req.method === 'POST') {
    const session = readSession();
    if (!session) { sendJson(res, 200, { ok: false, message: 'Entre na empresa para alterar o pedido.' }); return; }
    readBody(req).then((body) => actOnOrder(session, String(body.id || ''), String(body.action || ''), body.reason))
      .then((result) => sendJson(res, 200, result))
      .catch((err) => sendJson(res, 200, { ok: false, message: err.message || 'Não foi possível atualizar o pedido.' }));
    return;
  }
  if (url === '/pedidos/historico' && req.method === 'GET') {
    const session = readSession();
    if (!session) { sendJson(res, 200, { ok: false, message: 'Entre na empresa para ver o histórico.' }); return; }
    const id = String(query.get('id') || '');
    panelRequest('query', {
      collection: 'orderHistory',
      filters: [{ field: 'orderId', op: '==', value: id }],
      limit: 0,
      dfs_token: session.token,
    }).then((result) => {
      const events = rowsOf(result)
        .filter((event) => String(event.orderId || '') === id)
        .sort((a, b) => String(b.timestamp || '').localeCompare(String(a.timestamp || '')));
      sendJson(res, 200, { ok: true, events });
    }).catch((err) => sendJson(res, 200, { ok: false, message: err.message || 'Não li o histórico.' }));
    return;
  }
  if (url === '/pedidos/versao' && req.method === 'GET') {
    let version = '1.0.0';
    try {
      const text = fs.readFileSync(path.join(installDir, 'app-versao-pedidos.txt'), 'utf8').replace(/^\uFEFF/, '').trim();
      if (text) version = text;
    } catch (e) {}
    sendJson(res, 200, { ok: true, version });
    return;
  }
  if (url === '/registro/versao' && req.method === 'GET') {
    let version = '1.0.0';
    try {
      const candidates = [
        path.join(installDir, 'app-versao-registro.txt'),
        path.join(installDir, 'app-versao.txt'),
      ];
      for (const file of candidates) {
        if (!fs.existsSync(file)) continue;
        const text = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '').trim();
        if (text) { version = text; break; }
      }
    } catch (e) {}
    sendJson(res, 200, { ok: true, version });
    return;
  }
  if ((url === '/fila' || url === '/fila.html') && req.method === 'GET') {
    if (!fs.existsSync(filaHtmlFile)) { res.writeHead(404); res.end('fila.html'); return; }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(fs.readFileSync(filaHtmlFile));
    return;
  }
  if (url === '/fila/abrir' && (req.method === 'POST' || req.method === 'GET')) {
    const payload = { at: Date.now() };
    try {
      fs.mkdirSync(dataDir, { recursive: true });
      fs.writeFileSync(openFilaFile, JSON.stringify(payload));
      sendJson(res, 200, { ok: true, at: payload.at });
    } catch (e) {
      sendJson(res, 500, { ok: false, message: e.message || 'Não pedi abertura da fila.' });
    }
    return;
  }
  if (url === '/fila/alerta' && req.method === 'GET') {
    try { sendJson(res, 200, JSON.parse(fs.readFileSync(alertFile, 'utf8'))); }
    catch (e) { sendJson(res, 200, { active: false, sector: '', stopped: false }); }
    return;
  }
  if (url === '/fila/alerta' && req.method === 'POST') {
    readBody(req).then((body) => {
      const payload = { active: !!body.active, sector: String(body.sector || ''), stopped: !!body.stopped, at: Date.now() };
      fs.mkdirSync(dataDir, { recursive: true });
      fs.writeFileSync(alertFile, JSON.stringify(payload));
      sendJson(res, 200, payload);
    }).catch(() => sendJson(res, 400, { active: false, sector: '', stopped: false }));
    return;
  }
  if (url === '/fila/estado' && req.method === 'GET') {
    const session = readSession();
    if (!session || !session.token) {
      sendJson(res, 200, { ok: false, message: 'Entre na empresa para ver a fila operacional.' });
      return;
    }
    flushQueuePending(session).catch(() => {}).then(() => loadQueueState(session))
      .then((state) => sendJson(res, 200, state))
      .catch(() => {
        const cached = readQueueStateCache();
        const cid = String(session.companyId || '').trim();
        if (cached && cached.ok && String(cached.companyId || '') === cid) {
          sendJson(res, 200, { ...cached, offline: true, message: 'Site fora do ar — fila do último estado neste PC.' });
          return;
        }
        sendJson(res, 502, { ok: false, message: 'Não li a fila do site.' });
      });
    return;
  }
  if (url === '/fila/acao' && req.method === 'POST') {
    const session = readSession();
    if (!session || !session.token) {
      sendJson(res, 401, { ok: false, message: 'Entre na empresa para usar a fila operacional.' });
      return;
    }
    readBody(req).then(async (body) => {
      try {
        sendJson(res, 200, await queueAction(session, String(body.action || ''), String(body.sector || 'contas')));
      } catch (e) {
        sendJson(res, 400, { ok: false, message: e.message || 'Não atualizei a fila.' });
      }
    }).catch(() => sendJson(res, 400, { ok: false, message: 'Não li a ação da fila.' }));
    return;
  }
  if (url === '/fila/config' && req.method === 'GET') {
    const session = readSession();
    if (!session || !session.token) {
      sendJson(res, 200, { ok: false, message: 'Entre na empresa para ver a configuração.' });
      return;
    }
    loadQueueAlertSettings(session)
      .then((settings) => sendJson(res, 200, { ok: true, settings: settings || null, meId: String(session.userId || '') }))
      .catch(() => sendJson(res, 502, { ok: false, message: 'Não li a configuração do toque.' }));
    return;
  }
  if (url === '/fila/config' && req.method === 'POST') {
    const session = readSession();
    if (!session || !session.token) {
      sendJson(res, 401, { ok: false, message: 'Entre na empresa para salvar a configuração.' });
      return;
    }
    readBody(req).then(async (body) => {
      try {
        const settings = body && body.settings ? body.settings : body;
        await saveQueueAlertSettings(session, settings);
        sendJson(res, 200, { ok: true, settings });
      } catch (e) {
        sendJson(res, 400, { ok: false, message: e.message || 'Não gravei a configuração do toque.' });
      }
    }).catch(() => sendJson(res, 400, { ok: false, message: 'Não li a configuração do toque.' }));
    return;
  }
  if (url === '/pedidos/usar' && req.method === 'POST') {
    readBody(req).then(async (body) => {
      const token = String(body.token || '').trim();
      if (!token) { sendJson(res, 400, { ok: false, message: 'A sessão do painel não veio.' }); return; }
      try {
        const session = await adoptPanelToken(token);
        sendJson(res, 200, {
          ok: true,
          name: session.name || '',
          role: session.role || '',
          companyId: session.companyId || '',
          companyName: session.companyName || '',
          canRegister: canRegisterOrder(session),
        });
      } catch (err) {
        sendJson(res, 401, { ok: false, message: err.message || 'A sessão do painel não valeu.' });
      }
    }).catch(() => sendJson(res, 400, { ok: false, message: 'Não li a sessão.' }));
    return;
  }
  // Google no navegador do Windows: o site devolve o token aqui (WebView não passa no Google).
  if (url === '/oauth/callback' && req.method === 'GET') {
    const token = String(query.get('token') || '').trim();
    const oauthReadyFile = path.join(dataDir, 'oauth-ready.json');
    if (!token) {
      res.writeHead(400, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end('<!doctype html><meta charset="utf-8"><title>Login</title><body style="font-family:sans-serif;background:#09090b;color:#fafafa;display:grid;place-items:center;min-height:100vh"><p>Token ausente. Volte ao app e tente de novo.</p></body>');
      return;
    }
    adoptPanelToken(token).then((session) => {
      try {
        fs.writeFileSync(oauthReadyFile, JSON.stringify({
          ok: true,
          at: new Date().toISOString(),
          name: session.name || '',
          role: session.role || '',
          companyId: session.companyId || '',
          canRegister: canRegisterOrder(session),
        }));
      } catch (e) {}
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(
        '<!doctype html><meta charset="utf-8"><title>Login ok</title>'
        + '<body style="margin:0;min-height:100vh;display:grid;place-items:center;background:#09090b;color:#fafafa;font-family:Segoe UI,sans-serif">'
        + '<main style="text-align:center;padding:24px"><h1 style="margin:0 0 8px;font-size:22px">Entrou</h1>'
        + '<p style="margin:0;color:#a1a1aa">Pode voltar ao Registro Central / Fila. Esta aba pode fechar.</p></main>'
        + '<script>try{window.close()}catch(e){}</script></body>'
      );
    }).catch((err) => {
      res.writeHead(401, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end('<!doctype html><meta charset="utf-8"><body style="font-family:sans-serif;background:#09090b;color:#fb7185;display:grid;place-items:center;min-height:100vh"><p>'
        + String((err && err.message) || 'Sessão inválida.')
        + '</p></body>');
    });
    return;
  }
  if (url === '/oauth/status' && req.method === 'GET') {
    const oauthReadyFile = path.join(dataDir, 'oauth-ready.json');
    try {
      const data = JSON.parse(fs.readFileSync(oauthReadyFile, 'utf8'));
      if (data && data.ok) {
        try { fs.unlinkSync(oauthReadyFile); } catch (e) {}
        sendJson(res, 200, { ok: true, ready: true, name: data.name || '', role: data.role || '', companyId: data.companyId || '' });
        return;
      }
    } catch (e) {}
    sendJson(res, 200, { ok: true, ready: false });
    return;
  }
  if (url === '/oauth/clear' && req.method === 'POST') {
    try { fs.unlinkSync(path.join(dataDir, 'oauth-ready.json')); } catch (e) {}
    sendJson(res, 200, { ok: true });
    return;
  }
  if (url === '/pedidos/sair' && req.method === 'POST') {
    try { fs.unlinkSync(sessionFile); } catch (e) {}
    try { fs.unlinkSync(path.join(dataDir, 'oauth-ready.json')); } catch (e) {}
    sendJson(res, 200, { ok: true });
    return;
  }
  if (url === '/pedidos/imagens' && req.method === 'GET') {
    const session = readSession();
    if (!session) { sendJson(res, 200, { ok: false, images: {}, byCode: {} }); return; }
    const id = String(query.get('id') || '').trim();
    const ids = String(query.get('ids') || '').split(',').map((part) => part.trim()).filter(Boolean).slice(0, 40);
    const codes = String(query.get('codes') || '').split(',').map((part) => part.trim()).filter(Boolean).slice(0, 40);
    const wantedIds = id ? [id] : ids;
    // Igual ao site: consulta orderImages por orderCode/orderId (coleção inteira = 500).
    fetchOrderImages(session, wantedIds, codes).then((pack) => {
      const map = (pack && pack.map) || {};
      const byCode = (pack && pack.byCode) || {};
      if (id) sendJson(res, 200, { ok: true, images: map[id] || [], byCode });
      else if (wantedIds.length) {
        const part = {};
        wantedIds.forEach((key) => { part[key] = map[key] || []; });
        sendJson(res, 200, { ok: true, images: part, byCode });
      } else sendJson(res, 200, { ok: true, images: byCode, byCode });
    }).catch(() => sendJson(res, 200, { ok: false, images: id ? [] : {}, byCode: {} }));
    return;
  }
  if ((url === '/elite-cpa-logo-4.png' || url === '/elite-cpa-logo-fundo.png') && req.method === 'GET') {
    const name = url === '/elite-cpa-logo-fundo.png' ? 'elite-cpa-logo-fundo.png' : 'elite-cpa-logo-4.png';
    const logo = [
      path.join(installDir, name),
      path.join(codeDir, name),
    ].find((file) => fs.existsSync(file));
    if (!logo) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'no-store' });
    res.end(fs.readFileSync(logo));
    return;
  }
  res.writeHead(404);
  res.end();
});

function companyImageFilters(session) {
  const companyId = String((session && session.companyId) || '');
  // ADM / sem empresa: sem filtro, senão some o print de outra empresa (igual dfs-extras).
  if (!session || session.role === 'ADM_MASTER' || !companyId || companyId === 'all') return [];
  return [{ field: 'companyId', op: '==', value: companyId }];
}

function pushImage(bucket, key, dataUrl) {
  const imagem = dataUrl && dataUrl.indexOf('data:image/') === 0;
  const pdf = dataUrl && dataUrl.indexOf('data:application/pdf') === 0;
  if (!key || (!imagem && !pdf)) return;
  if (!bucket[key]) bucket[key] = [];
  if (bucket[key].indexOf(dataUrl) >= 0) return;
  const pdfs = bucket[key].filter((item) => String(item).indexOf('data:application/pdf') === 0).length;
  const imagens = bucket[key].length - pdfs;
  if (pdf && pdfs >= 2) return;
  if (imagem && imagens >= 4) return;
  bucket[key].push(dataUrl);
}

function absorbImageRows(rows, map, byCode) {
  const pdfId = {};
  const pdfCode = {};
  (rows || []).forEach((row) => {
    const dataUrl = String(row.dataUrl || row.url || '');
    if (dataUrl.indexOf('data:application/pdf') !== 0) return;
    const orderId = String(row.orderId || row.order_id || '');
    const orderCode = String(row.orderCode || row.order_code || '');
    if (orderId) pdfId[orderId] = true;
    if (orderCode) pdfCode[orderCode] = true;
  });
  (rows || []).forEach((row) => {
    const orderId = String(row.orderId || row.order_id || '');
    const orderCode = String(row.orderCode || row.order_code || '');
    const dataUrl = String(row.dataUrl || row.url || '');
    if (row.fromPdf && ((orderId && pdfId[orderId]) || (orderCode && pdfCode[orderCode]))) return;
    pushImage(map, orderId, dataUrl);
    pushImage(byCode, orderCode, dataUrl);
  });
}

function fetchOrderImages(session, orderIds, orderCodes) {
  const ids = (orderIds || []).map((v) => String(v || '').trim()).filter(Boolean).slice(0, 40);
  const codes = (orderCodes || []).map((v) => String(v || '').trim()).filter(Boolean).slice(0, 40);
  if (!ids.length && !codes.length) return Promise.resolve({ map: {}, byCode: {} });
  const base = companyImageFilters(session);
  const map = {};
  const byCode = {};
  // Site busca primeiro por orderCode — mais estável que só orderId.
  const first = codes.length
    ? panelRequest('query', {
      collection: 'orderImages',
      filters: base.concat([{ field: 'orderCode', op: 'in', value: codes }]),
      limit: 80,
      dfs_token: session.token,
    })
    : panelRequest('query', {
      collection: 'orderImages',
      filters: base.concat([{ field: 'orderId', op: 'in', value: ids }]),
      limit: 80,
      dfs_token: session.token,
    });
  return first.then((result) => {
    absorbImageRows(rowsOf(result), map, byCode);
    const missing = ids.filter((key) => !map[key] || !map[key].length);
    if (!missing.length || !ids.length) return { map, byCode };
    // Completa o que faltou pelo orderId (prints sem código ou código divergente).
    return panelRequest('query', {
      collection: 'orderImages',
      filters: base.concat([{ field: 'orderId', op: 'in', value: missing }]),
      limit: 80,
      dfs_token: session.token,
    }).then((second) => {
      absorbImageRows(rowsOf(second), map, byCode);
      return { map, byCode };
    }).catch(() => ({ map, byCode }));
  });
}

const listenPort = Number(process.env.DFS_PORT || 8767) || 8767;
server.on('error', (err) => {
  console.error('[pedidos] servidor:', err && err.message ? err.message : err);
});
process.on('uncaughtException', (err) => {
  console.error('[pedidos] uncaughtException:', err && err.stack ? err.stack : err);
});
process.on('unhandledRejection', (err) => {
  console.error('[pedidos] unhandledRejection:', err && err.stack ? err.stack : err);
});
server.listen(listenPort, '127.0.0.1');
console.log('[pedidos] http://127.0.0.1:' + listenPort);
