/**
 * ShopEase - Backend HTTP Server, Role-Based Auth & AI Shopping Assistant API
 * Runs out of the box with standard Node.js (zero external npm dependencies required).
 */

const http = require('http');
const https = require('https');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const crypto = require('crypto');

const ROOT_DIR = __dirname;

// Load environment variables from .env file if present (without overriding existing env)
function loadEnvFile() {
  const envPath = path.join(ROOT_DIR, '.env');
  if (!fs.existsSync(envPath)) return;
  try {
    const raw = fs.readFileSync(envPath, 'utf8');
    raw.split(/\r?\n/).forEach(line => {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) return;
      const eqIdx = trimmed.indexOf('=');
      if (eqIdx === -1) return;
      const key = trimmed.slice(0, eqIdx).trim();
      let val = trimmed.slice(eqIdx + 1).trim();
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
        val = val.slice(1, -1);
      }
      if (key && process.env[key] === undefined) {
        process.env[key] = val;
      }
    });
  } catch (err) {
    console.warn('Warning: Could not parse .env file:', err.message);
  }
}

loadEnvFile();

const PORT = process.env.PORT || 3000;
const AUTH_SECRET = process.env.AUTH_SECRET || crypto.createHash('sha256').update(ROOT_DIR + '|shopease-auth-v1').digest('hex');
const AUTH_COOKIE_NAME = 'shopease_token';

const MIME_TYPES = {
  '.html': 'text/html; charset=UTF-8',
  '.css': 'text/css; charset=UTF-8',
  '.js': 'application/javascript; charset=UTF-8',
  '.json': 'application/json',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.webp': 'image/webp'
};

// ============================================================================
// STORE CATALOG & POLICIES (Canonical Data)
// ============================================================================
function loadCatalog() {
  const productsJs = fs.readFileSync(path.join(ROOT_DIR, 'js/products.js'), 'utf8');
  const sandbox = { window: {} };
  vm.runInNewContext(productsJs, sandbox);
  return {
    PRODUCTS: sandbox.window.PRODUCTS || [],
    CATEGORIES: sandbox.window.CATEGORIES || [],
    CURRENCY_CONFIG: sandbox.window.CURRENCY_CONFIG || {
      currency: 'INR',
      symbol: '₹',
      code: 'INR',
      locale: 'en-IN',
      exchangeRate: 92.48
    }
  };
}

const STORE_POLICIES = {
  brandName: 'ShopEase',
  currency: 'INR (₹)',
  freeShippingThreshold: 5000,
  standardShippingFee: 924,
  taxRatePercent: 5,
  dispatchTime: 'Within 24 hours from regional distribution hubs',
  deliveryWindow: '2 to 4 business days',
  returnPolicy: '30-day no-questions-asked return window in original condition and packaging. Return postage is covered by ShopEase.',
  warranty: '1-year manufacturer guarantee on all consumer electronics with free repair or unit replacement.',
  orderModificationWindow: 'Orders can be modified or cancelled within 2 hours of placement.',
  coupons: [
    { code: 'SAVE10', description: 'Flat 10% instant discount on cart order value' },
    { code: 'WELCOME20', description: '20% Welcome Offer for first-time shoppers and registered customers' },
    { code: 'FREESHIP', description: '100% Free Express delivery on any order size' }
  ],
  paymentMethods: [
    'Cash on Delivery (₹ INR)',
    'Cards / RuPay (₹ INR Demo)',
    'UPI / Net Banking (₹ INR Demo)'
  ],
  helpline: '1-800-SHOPEASE'
};

// ============================================================================
// IN-MEMORY AUTH & ORDER STORES (Synced with Frontend Demo Accounts)
// ============================================================================
const adminStore = [
  {
    id: 'adm-01',
    name: 'Super Administrator',
    email: (process.env.ADMIN_EMAIL || 'admin@shopease.com').toLowerCase(),
    password: process.env.ADMIN_PASSWORD || 'Admin@1234',
    role: 'Super Admin',
    authRole: 'ADMIN',
    department: 'Executive Operations',
    avatar: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&w=300&q=80'
  },
  {
    id: 'adm-02',
    name: 'Pooja Nair',
    email: 'manager@shopease.com',
    password: 'Manager@1234',
    role: 'Store Manager',
    authRole: 'ADMIN',
    department: 'Catalog & Merchandising',
    avatar: 'https://images.unsplash.com/photo-1580489944761-15a19d654956?auto=format&fit=crop&w=300&q=80'
  }
];

const userStore = [
  {
    id: 1,
    name: 'Alex Johnson',
    email: 'alex@example.com',
    password: 'password123',
    phone: '+1 (555) 019-2834',
    address: '742 Evergreen Terrace',
    city: 'Springfield',
    state: 'Oregon',
    pincode: '97477',
    status: 'active',
    role: 'customer',
    authRole: 'USER'
  },
  {
    id: 2,
    name: 'Priya Sharma',
    email: 'priya.sharma@example.in',
    password: 'password123',
    phone: '+91 98201 55432',
    address: 'Flat 402, Lotus Residency, Indiranagar',
    city: 'Bengaluru',
    state: 'Karnataka',
    pincode: '560038',
    status: 'active',
    role: 'customer',
    authRole: 'USER'
  },
  {
    id: 3,
    name: 'Rahul Verma',
    email: 'rahul.verma@example.in',
    password: 'password123',
    phone: '+91 91234 56789',
    address: 'B-12, Sector 62',
    city: 'Noida',
    state: 'Uttar Pradesh',
    pincode: '201301',
    status: 'active',
    role: 'customer',
    authRole: 'USER'
  },
  {
    id: 4,
    name: 'Ananya Patel',
    email: 'ananya.patel@example.in',
    password: 'password123',
    phone: '+91 98450 11223',
    address: '18 Marine Drive',
    city: 'Mumbai',
    state: 'Maharashtra',
    pincode: '400020',
    status: 'deactivated',
    role: 'customer',
    authRole: 'USER'
  },
  {
    id: 5,
    name: 'Vikram Malhotra',
    email: 'vikram.m@example.in',
    password: 'password123',
    phone: '+91 97112 33445',
    address: 'Plot 88, Banjara Hills',
    city: 'Hyderabad',
    state: 'Telangana',
    pincode: '500034',
    status: 'active',
    role: 'customer',
    authRole: 'USER'
  }
];

const orderStore = [
  {
    orderId: 'SE-948201',
    createdAt: '2026-11-26T16:30:00.000Z',
    customer: { name: 'Priya Sharma', email: 'priya.sharma@example.in', city: 'Bengaluru', state: 'Karnataka' },
    items: [
      { productId: 5, name: 'AeroTune Noise-Cancelling Headphones', quantity: 1, price: 12946 },
      { productId: 1, name: 'Classic Oxford Cotton Shirt', quantity: 2, price: 3236 }
    ],
    paymentMethod: 'UPI / Net Banking (₹ INR Demo)',
    total: '₹20,389',
    totalNum: 20389,
    itemsCount: 3,
    status: 'Delivered',
    notes: 'Delivered via Express Courier.'
  },
  {
    orderId: 'SE-948195',
    createdAt: '2026-11-25T11:20:00.000Z',
    customer: { name: 'Alex Johnson', email: 'alex@example.com', city: 'Mumbai', state: 'Maharashtra' },
    items: [
      { productId: 6, name: 'PulseFit Smartwatch Pro Series 5', quantity: 1, price: 8322 }
    ],
    paymentMethod: 'Cards / RuPay (₹ INR Demo)',
    total: '₹8,738',
    totalNum: 8738,
    itemsCount: 1,
    status: 'Shipped',
    notes: 'In transit with BlueDart. Tracking: BDT-9948214'
  },
  {
    orderId: 'SE-948188',
    createdAt: '2026-11-24T14:45:00.000Z',
    customer: { name: 'Rahul Verma', email: 'rahul.verma@example.in', city: 'Noida', state: 'Uttar Pradesh' },
    items: [
      { productId: 9, name: 'CloudStride Pro Running Sneakers', quantity: 1, price: 7398 },
      { productId: 13, name: 'Artisan Top-Grain Leather Messenger Bag', quantity: 1, price: 9248 }
    ],
    paymentMethod: 'Cash on Delivery (₹ INR)',
    total: '₹17,478',
    totalNum: 17478,
    itemsCount: 2,
    status: 'Processing',
    notes: 'Order packaged, awaiting courier pickup.'
  },
  {
    orderId: 'SE-948172',
    createdAt: '2026-11-23T09:15:00.000Z',
    customer: { name: 'Vikram Malhotra', email: 'vikram.m@example.in', city: 'Hyderabad', state: 'Telangana' },
    items: [
      { productId: 21, name: 'CrispWave Digital Air Fryer 5.8-Quart', quantity: 1, price: 8322 }
    ],
    paymentMethod: 'UPI / Net Banking (₹ INR Demo)',
    total: '₹8,738',
    totalNum: 8738,
    itemsCount: 1,
    status: 'Delivered',
    notes: 'Handed over to customer.'
  },
  {
    orderId: 'SE-948160',
    createdAt: '2026-11-22T19:00:00.000Z',
    customer: { name: 'Kavita Rao', email: 'kavita.rao@example.in', city: 'Chennai', state: 'Tamil Nadu' },
    items: [
      { productId: 17, name: 'Botanical Radiance Anti-Aging Facial Serum', quantity: 2, price: 4162 },
      { productId: 3, name: 'Floral Wrap Summer Midi Dress', quantity: 1, price: 3930 }
    ],
    paymentMethod: 'Cards / RuPay (₹ INR Demo)',
    total: '₹12,867',
    totalNum: 12867,
    itemsCount: 3,
    status: 'Delivered',
    notes: 'Delivered on time.'
  },
  {
    orderId: 'SE-948152',
    createdAt: '2026-11-20T12:10:00.000Z',
    customer: { name: 'Amitabh Joshi', email: 'amitabh.j@example.in', city: 'Pune', state: 'Maharashtra' },
    items: [
      { productId: 2, name: 'Vintage Distressed Denim Jacket', quantity: 1, price: 6473 }
    ],
    paymentMethod: 'Cash on Delivery (₹ INR)',
    total: '₹6,797',
    totalNum: 6797,
    itemsCount: 1,
    status: 'Pending',
    notes: 'Awaiting customer address confirmation call.'
  }
];

// Admin login brute-force tracker per IP
const adminLoginAttempts = new Map();

// ============================================================================
// TOKEN, COOKIE & HTTP HELPERS
// ============================================================================
function base64UrlEncode(input) {
  return Buffer.from(input).toString('base64').replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
}

function base64UrlDecode(input) {
  let str = input.replace(/-/g, '+').replace(/_/g, '/');
  while (str.length % 4) str += '=';
  return Buffer.from(str, 'base64').toString('utf8');
}

function signToken(payload, ttlMs = 8 * 60 * 60 * 1000) {
  const fullPayload = {
    ...payload,
    iat: Date.now(),
    exp: Date.now() + ttlMs
  };
  const encoded = base64UrlEncode(JSON.stringify(fullPayload));
  const sig = crypto.createHmac('sha256', AUTH_SECRET).update(encoded).digest('base64')
    .replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
  return `${encoded}.${sig}`;
}

function verifyToken(token) {
  if (!token || typeof token !== 'string' || !token.includes('.')) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  const expectedSig = crypto.createHmac('sha256', AUTH_SECRET).update(encoded).digest('base64')
    .replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');

  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }

  try {
    const decoded = JSON.parse(base64UrlDecode(encoded));
    if (!decoded.exp || decoded.exp < Date.now()) {
      return null;
    }
    return decoded;
  } catch (e) {
    return null;
  }
}

function parseCookies(req) {
  const header = req.headers.cookie || '';
  const cookies = {};
  header.split(';').forEach(pair => {
    const idx = pair.indexOf('=');
    if (idx > -1) {
      const k = pair.slice(0, idx).trim();
      const v = decodeURIComponent(pair.slice(idx + 1).trim());
      cookies[k] = v;
    }
  });
  return cookies;
}

function getAuthSession(req) {
  const authHeader = req.headers.authorization || '';
  if (authHeader.startsWith('Bearer ')) {
    const bearer = verifyToken(authHeader.slice(7).trim());
    if (bearer) return bearer;
  }
  const cookies = parseCookies(req);
  if (cookies[AUTH_COOKIE_NAME]) {
    return verifyToken(cookies[AUTH_COOKIE_NAME]);
  }
  return null;
}

function buildCookieHeader(token, maxAgeSeconds) {
  return `${AUTH_COOKIE_NAME}=${encodeURIComponent(token)}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${maxAgeSeconds}`;
}

function clearCookieHeader() {
  return `${AUTH_COOKIE_NAME}=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0`;
}

function sendJson(res, statusCode, data, extraHeaders = {}) {
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=UTF-8',
    'Cache-Control': 'no-store',
    ...extraHeaders
  });
  res.end(JSON.stringify(data, null, 2));
}

function readJsonBody(req, maxBytes = 1024 * 256) {
  return new Promise((resolve, reject) => {
    let body = '';
    let size = 0;
    req.on('data', chunk => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(new Error('Payload too large'));
        req.destroy();
        return;
      }
      body += chunk;
    });
    req.on('end', () => {
      if (!body.trim()) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(body));
      } catch (e) {
        reject(new Error('Invalid JSON payload'));
      }
    });
    req.on('error', reject);
  });
}

function formatINR(amount) {
  const num = Number(amount) || 0;
  const hasDecimals = num % 1 !== 0;
  const formatted = new Intl.NumberFormat('en-IN', {
    minimumFractionDigits: hasDecimals ? 2 : 0,
    maximumFractionDigits: hasDecimals ? 2 : 0
  }).format(num);
  return `₹${formatted}`;
}

function escapeHtml(str) {
  return String(str || '').replace(/[&<>'"]/g, tag => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' }[tag] || tag));
}

// ============================================================================
// AI SHOPPING ASSISTANT (Real AI API + Grounded ShopEase Fallback)
// ============================================================================
function httpsPostJson(urlStr, headers, payload, timeoutMs = 12000) {
  return new Promise((resolve, reject) => {
    const parsed = new URL(urlStr);
    const bodyStr = JSON.stringify(payload);
    const req = https.request({
      hostname: parsed.hostname,
      port: parsed.port || 443,
      path: parsed.pathname + parsed.search,
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(bodyStr),
        ...headers
      }
    }, res => {
      let data = '';
      res.on('data', chunk => { data += chunk; });
      res.on('end', () => {
        try {
          const json = JSON.parse(data || '{}');
          if (res.statusCode >= 200 && res.statusCode < 300) {
            resolve(json);
          } else {
            reject(new Error(json.error?.message || `AI API HTTP ${res.statusCode}`));
          }
        } catch (err) {
          reject(new Error('Invalid JSON from AI provider'));
        }
      });
    });

    req.setTimeout(timeoutMs, () => {
      req.destroy(new Error('AI API request timed out'));
    });
    req.on('error', reject);
    req.write(bodyStr);
    req.end();
  });
}

function buildGroundedContext(clientContext, userMessage) {
  const { PRODUCTS, CATEGORIES } = loadCatalog();
  const safeCtx = clientContext && typeof clientContext === 'object' ? clientContext : {};

  // Authoritative catalog summary
  const catalogById = new Map(PRODUCTS.map(p => [p.id, p]));

  // Resolve cart items with authoritative prices
  const rawCart = Array.isArray(safeCtx.cart) ? safeCtx.cart : [];
  const resolvedCart = rawCart
    .map(item => {
      const prod = catalogById.get(Number(item.productId));
      if (!prod) return null;
      const qty = Math.max(1, Number(item.quantity) || 1);
      return {
        id: prod.id,
        name: prod.name,
        category: prod.category,
        quantity: qty,
        unitPrice: prod.sellingPrice,
        unitPriceFormatted: formatINR(prod.sellingPrice),
        lineTotal: prod.sellingPrice * qty,
        lineTotalFormatted: formatINR(prod.sellingPrice * qty)
      };
    })
    .filter(Boolean);

  const cartSubtotal = resolvedCart.reduce((sum, i) => sum + i.lineTotal, 0);
  const cartFreeShippingRemaining = Math.max(0, STORE_POLICIES.freeShippingThreshold - cartSubtotal);

  // Resolve wishlist items
  const rawWishlist = Array.isArray(safeCtx.wishlist) ? safeCtx.wishlist : [];
  const resolvedWishlist = rawWishlist
    .map(id => catalogById.get(Number(id)))
    .filter(Boolean)
    .map(prod => ({
      id: prod.id,
      name: prod.name,
      category: prod.category,
      sellingPrice: prod.sellingPrice,
      priceFormatted: formatINR(prod.sellingPrice),
      stock: prod.stock
    }));

  // Combine orders (backend + client localOrders) and only expose matching userEmail or explicitly queried Order ID
  const allOrdersMap = new Map();
  orderStore.forEach(o => { if (o && o.orderId) allOrdersMap.set(String(o.orderId).toUpperCase(), o); });
  if (Array.isArray(safeCtx.localOrders)) {
    safeCtx.localOrders.forEach(o => {
      if (o && o.orderId) {
        const key = String(o.orderId).toUpperCase();
        if (!allOrdersMap.has(key)) allOrdersMap.set(key, o);
      }
    });
  }

  const queriedOrderIds = (String(userMessage || '').match(/SE-\d{4,8}/gi) || []).map(id => id.toUpperCase());
  const userEmail = (safeCtx.userEmail || '').trim().toLowerCase();

  const matchedOrders = [];
  allOrdersMap.forEach((order, idKey) => {
    const orderEmail = (order.customer?.email || '').trim().toLowerCase();
    if (queriedOrderIds.includes(idKey) || (userEmail && orderEmail === userEmail)) {
      matchedOrders.push({
        orderId: order.orderId,
        status: order.status || 'Confirmed',
        total: order.total || formatINR(order.totalNum || 0),
        paymentMethod: order.paymentMethod || 'N/A',
        createdAt: order.createdAt || order.date || '',
        city: order.customer?.city || '',
        notes: order.notes || '',
        itemsCount: order.itemsCount || (Array.isArray(order.items) ? order.items.length : 0),
        items: Array.isArray(order.items) ? order.items.map(it => ({
          name: it.name,
          quantity: it.quantity,
          price: it.price ? formatINR(it.price) : undefined
        })) : []
      });
    }
  });

  return {
    PRODUCTS,
    CATEGORIES,
    cart: resolvedCart,
    cartSubtotal,
    cartSubtotalFormatted: formatINR(cartSubtotal),
    cartFreeShippingRemaining,
    cartFreeShippingRemainingFormatted: formatINR(cartFreeShippingRemaining),
    wishlist: resolvedWishlist,
    userName: safeCtx.userName || null,
    userEmail: userEmail || null,
    matchedOrders,
    queriedOrderIds
  };
}

function buildAiSystemPrompt(grounded) {
  const compactCatalog = grounded.PRODUCTS.map(p => ({
    id: p.id,
    name: p.name,
    category: p.category,
    sellingPriceINR: p.sellingPrice,
    originalPriceINR: p.originalPrice,
    discountPercent: p.originalPrice > p.sellingPrice ? Math.round(((p.originalPrice - p.sellingPrice) / p.originalPrice) * 100) : 0,
    rating: p.rating,
    reviewCount: p.reviewCount,
    stock: p.stock,
    badge: p.badge,
    isFeatured: p.isFeatured,
    isPopular: p.isPopular,
    isNew: p.isNew,
    features: p.features
  }));

  return [
    'You are the friendly, concise AI Shopping Assistant for ShopEase, an Indian Rupee (₹ INR) online shopping store.',
    'STRICT GROUNDING RULES:',
    '1. NEVER invent or guess product names, prices, discounts, stock counts, order statuses, tracking numbers, or store policies.',
    '2. Quote prices strictly in Indian Rupees (₹) using Indian numbering (e.g., ₹3,236 or ₹12,946) matching the exact numbers in the catalog below.',
    '3. When recommending a product, include a helpful markdown link like [Product Name](product.html?id=ID) so the user can open it directly.',
    '4. For orders, ONLY report orders present in MATCHED_ORDERS below. If the user asks about an order that is not in MATCHED_ORDERS, politely say you could not find that order and ask them to sign in or share a valid Order ID (e.g., SE-948201).',
    '5. Keep answers warm, scannable, well-formatted with short bullets, and concise.',
    '',
    'SHOPEASE POLICIES:',
    JSON.stringify(STORE_POLICIES),
    '',
    'CATEGORIES:',
    JSON.stringify(grounded.CATEGORIES.map(c => ({ name: c.name, title: c.title, description: c.description, count: c.count }))),
    '',
    'PRODUCT CATALOG (AUTHORITATIVE):',
    JSON.stringify(compactCatalog),
    '',
    'CURRENT CUSTOMER CONTEXT:',
    JSON.stringify({
      loggedInUser: grounded.userName ? { name: grounded.userName, email: grounded.userEmail } : null,
      cart: {
        itemsCount: grounded.cart.reduce((s, i) => s + i.quantity, 0),
        subtotal: grounded.cartSubtotalFormatted,
        freeShippingRemaining: grounded.cartFreeShippingRemainingFormatted,
        items: grounded.cart
      },
      wishlist: grounded.wishlist,
      matchedOrders: grounded.matchedOrders
    })
  ].join('\n');
}

async function callRealAiProvider(message, history, grounded) {
  const geminiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || (process.env.AI_PROVIDER === 'gemini' ? process.env.AI_API_KEY : '');
  const openaiKey = process.env.OPENAI_API_KEY || (process.env.AI_PROVIDER === 'openai' ? process.env.AI_API_KEY : '');

  const systemPrompt = buildAiSystemPrompt(grounded);
  const safeHistory = Array.isArray(history)
    ? history.slice(-8).filter(m => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string')
    : [];

  if (geminiKey) {
    const model = process.env.GEMINI_MODEL || 'gemini-2.5-flash';
    const contents = safeHistory.map(m => ({
      role: m.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: m.content }]
    }));
    contents.push({ role: 'user', parts: [{ text: message }] });

    const data = await httpsPostJson(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(geminiKey)}`,
      {},
      {
        system_instruction: { parts: [{ text: systemPrompt }] },
        contents,
        generationConfig: { temperature: 0.4, maxOutputTokens: 600 }
      }
    );

    const text = data?.candidates?.[0]?.content?.parts?.map(p => p.text || '').join('').trim();
    if (!text) throw new Error('Empty response from Gemini API');
    return { reply: text, provider: 'gemini' };
  }

  if (openaiKey) {
    const model = process.env.OPENAI_MODEL || 'gpt-4o-mini';
    const messages = [
      { role: 'system', content: systemPrompt },
      ...safeHistory.map(m => ({ role: m.role, content: m.content })),
      { role: 'user', content: message }
    ];

    const data = await httpsPostJson(
      'https://api.openai.com/v1/chat/completions',
      { Authorization: `Bearer ${openaiKey}` },
      { model, messages, temperature: 0.4, max_tokens: 600 }
    );

    const text = data?.choices?.[0]?.message?.content?.trim();
    if (!text) throw new Error('Empty response from OpenAI API');
    return { reply: text, provider: 'openai' };
  }

  return null;
}

function generateGroundedFallbackReply(message, grounded) {
  const q = String(message || '').trim().toLowerCase();
  const products = grounded.PRODUCTS;

  const formatProdLine = (p) => {
    const disc = p.originalPrice > p.sellingPrice
      ? ` (~${Math.round(((p.originalPrice - p.sellingPrice) / p.originalPrice) * 100)}% off from ${formatINR(p.originalPrice)})`
      : '';
    return `• **[${p.name}](product.html?id=${p.id})** — **${formatINR(p.sellingPrice)}**${disc} · ★ ${p.rating} (${p.stock > 0 ? `${p.stock} in stock` : 'Out of stock'})`;
  };

  // 1. Specific Order ID or Order Status inquiry
  if (grounded.queriedOrderIds.length > 0 || /\b(order status|my order|track order|order help|where is my order|orders)\b/i.test(q)) {
    if (grounded.matchedOrders.length > 0) {
      const orderLines = grounded.matchedOrders.slice(0, 4).map(o => {
        const itemSummary = (o.items || []).map(it => `${it.name} ×${it.quantity}`).join(', ');
        return `• **Order ${o.orderId}** — Status: **${o.status}** | Total: **${o.total}** | Payment: ${o.paymentMethod}${itemSummary ? ` | Items: ${itemSummary}` : ''}${o.notes ? ` (${o.notes})` : ''}`;
      }).join('\n');
      return {
        reply: `Here is what I found for your order(s):\n\n${orderLines}\n\nNeed to modify or cancel? Orders can be modified or cancelled within **2 hours** of placement. You can also reach our helpline at **${STORE_POLICIES.helpline}** via the [Contact Page](contact.html).`,
        suggestions: ['Payment Help', 'Return Policy', 'Find Products']
      };
    }

    if (grounded.queriedOrderIds.length > 0) {
      return {
        reply: `I couldn't find an order matching **${grounded.queriedOrderIds.join(', ')}** in our current records. Please double-check the Order ID (format like \`SE-948201\`) or [contact support](contact.html).`,
        suggestions: ['Order Help', 'Return Policy', 'Shop Now']
      };
    }

    return {
      reply: `Here is how ordering & checkout work on **ShopEase**:\n\n1. Add items to your [Shopping Cart](cart.html) and apply any promo code (\`SAVE10\`, \`WELCOME20\`, or \`FREESHIP\`).\n2. Proceed to [Checkout](checkout.html) and enter your delivery address.\n3. Choose Cash on Delivery (₹ INR), Cards / RuPay, or UPI / Net Banking.\n4. Place your order to receive a unique Order ID (e.g. \`SE-XXXXXX\`).\n\n**Delivery:** Dispatches within 24 hours and arrives in **2–4 business days** (Free over **₹5,000**). If you'd like me to look up an existing order, share your Order ID (e.g. \`SE-948201\`) or sign in!`,
      suggestions: ['My Cart', 'Best Offers', 'Payment Help']
    };
  }

  // 2. My Cart
  if (/\b(my cart|cart|bag|subtotal|checkout)\b/i.test(q) && !/\bhow.*checkout\b/i.test(q)) {
    if (grounded.cart.length === 0) {
      return {
        reply: `Your shopping cart is currently empty! Explore our [Shop Catalog](shop.html) or check [Today's Offers](offers.html) to add products. Orders over **₹5,000** get **FREE shipping**!`,
        suggestions: ['Find Products', 'Best Offers', 'My Wishlist']
      };
    }
    const lines = grounded.cart.map(c => `• **${c.name}** × ${c.quantity} — **${c.lineTotalFormatted}** (${c.unitPriceFormatted} each)`).join('\n');
    const shippingMsg = grounded.cartFreeShippingRemaining === 0
      ? 'You qualify for **FREE shipping**!'
      : `Add **${grounded.cartFreeShippingRemainingFormatted}** more to unlock **FREE shipping** (standard shipping is ₹924).`;
    return {
      reply: `Here's what's currently in your cart:\n\n${lines}\n\n**Subtotal:** ${grounded.cartSubtotalFormatted}\n${shippingMsg}\n\nYou can review your items in [My Cart](cart.html) or go straight to [Checkout](checkout.html).`,
      suggestions: ['Best Offers', 'Payment Help', 'Order Help']
    };
  }

  // 3. My Wishlist
  if (/\b(wishlist|wish list|saved items|favorites|favourites)\b/i.test(q)) {
    if (grounded.wishlist.length === 0) {
      return {
        reply: `Your wishlist is empty right now. Tap the heart icon on any product in [Shop](shop.html) to save it for later!`,
        suggestions: ['Find Products', 'Best Offers', 'My Cart']
      };
    }
    const lines = grounded.wishlist.map(w => `• **[${w.name}](product.html?id=${w.id})** — **${w.priceFormatted}** (${w.stock > 0 ? 'In Stock' : 'Out of Stock'})`).join('\n');
    return {
      reply: `You have **${grounded.wishlist.length}** saved item(s) in your [Wishlist](wishlist.html):\n\n${lines}`,
      suggestions: ['My Cart', 'Best Offers', 'Find Products']
    };
  }

  // 4. Best Offers / Discounts / Coupons
  if (/\b(offer|offers|deal|deals|discount|coupon|promo|sale|save10|welcome20|freeship)\b/i.test(q)) {
    const topDeals = [...products]
      .filter(p => p.originalPrice > p.sellingPrice)
      .sort((a, b) => ((b.originalPrice - b.sellingPrice) / b.originalPrice) - ((a.originalPrice - a.sellingPrice) / a.originalPrice))
      .slice(0, 4);
    const couponLines = STORE_POLICIES.coupons.map(c => `• \`${c.code}\` — ${c.description}`).join('\n');
    return {
      reply: `Here are the **best offers & promo codes** currently active on ShopEase:\n\n**Active Promo Codes:**\n${couponLines}\n\n**Top Discounted Products:**\n${topDeals.map(formatProdLine).join('\n')}\n\nBrowse all deals on our [Offers Page](offers.html)!`,
      suggestions: ['Find Products', 'My Cart', 'Payment Help']
    };
  }

  // 5. Payment Help
  if (/\b(payment|pay|upi|cod|cash on delivery|rupay|card|tax|gst)\b/i.test(q)) {
    return {
      reply: `**ShopEase Payment Information:**\n\n• **Accepted Methods:** ${STORE_POLICIES.paymentMethods.join(', ')}\n• **Currency:** All prices are in **Indian Rupees (₹ INR)**\n• **Tax:** Standard **5% tax** applied at checkout\n• **Shipping:** **FREE** on orders **₹5,000+**, otherwise **₹924** (or use code \`FREESHIP\`)\n• **Promo Codes:** \`SAVE10\` (10% off) and \`WELCOME20\` (20% off)\n\nReady to check out? Visit [Cart](cart.html) or [Checkout](checkout.html).`,
      suggestions: ['My Cart', 'Order Help', 'Best Offers']
    };
  }

  // 6. Delivery / Shipping / Returns / Warranty
  if (/\b(deliver|delivery|shipping|return|refund|warranty|cancel|exchange|policy)\b/i.test(q)) {
    return {
      reply: `**Shipping, Returns & Warranty Policy:**\n\n• **Dispatch & Delivery:** Ships within **24 hours** and arrives in **2–4 business days**.\n• **Shipping Cost:** **FREE** on orders over **₹5,000**; **₹924** standard shipping below ₹5,000.\n• **Returns:** **30-day** no-questions-asked return window (original condition & packaging, return postage covered by ShopEase).\n• **Warranty:** **1-year** manufacturer guarantee on all electronics.\n• **Order Changes:** Modify or cancel within **2 hours** of placing your order.\n\nVisit our [Contact & FAQ Page](contact.html) or call **${STORE_POLICIES.helpline}** for assistance.`,
      suggestions: ['Order Help', 'Payment Help', 'Find Products']
    };
  }

  // 7. Category / Price / Product Search & Recommendations
  const categoryAliases = [
    { cat: 'Clothing', keys: ['cloth', 'clothing', 'shirt', 'dress', 'jacket', 'chino', 'trouser', 'apparel', 'fashion'] },
    { cat: 'Electronics', keys: ['electronic', 'electronics', 'headphone', 'smartwatch', 'speaker', 'camera', 'tech', 'gadget'] },
    { cat: 'Footwear', keys: ['footwear', 'shoe', 'shoes', 'sneaker', 'boot', 'loafer', 'oxford'] },
    { cat: 'Accessories', keys: ['accessor', 'makeup', 'brush', 'mirror', 'vanity', 'pouch', 'sponge', 'lumea', 'bag', 'backpack', 'sunglass', 'wallet'] },
    { cat: 'Beauty', keys: ['beauty', 'k-beauty', 'kbeauty', 'korean', 'cushion', 'compact', 'serum', 'skin', 'skincare', 'moisturizer', 'hair', 'lipstick', 'lip', 'cheek', 'cosmetic', 'peach'] },
    { cat: 'Home Appliances', keys: ['appliance', 'appliances', 'air fryer', 'fryer', 'espresso', 'coffee', 'vacuum', 'iron', 'kitchen', 'home'] }
  ];

  // Check price ceiling like "under 5000" or "below ₹10,000"
  const priceMatch = q.match(/(?:under|below|less than|within|max)\s*₹?\s*([\d,]+)/i);
  const maxPrice = priceMatch ? Number(priceMatch[1].replace(/,/g, '')) : null;

  let matchedProds = products;
  const matchedCat = categoryAliases.find(c => c.keys.some(k => q.includes(k)));
  if (matchedCat) {
    matchedProds = matchedProds.filter(p => p.category.toLowerCase() === matchedCat.cat.toLowerCase());
  }

  // Keyword filter if specific words don't just say "find products"
  const stopWords = new Set(['find', 'product', 'products', 'show', 'me', 'recommend', 'recommendation', 'best', 'good', 'some', 'for', 'with', 'under', 'below', 'less', 'than', 'price', 'in', 'rupees', 'inr', 'want', 'looking', 'buy', 'need', 'about', 'what', 'do', 'you', 'have', 'the', 'a', 'an', 'of', 'to', 'and', 'or']);
  const tokens = q.replace(/[^\w\s]/g, ' ').split(/\s+/).filter(w => w.length > 2 && !stopWords.has(w) && !/^\d+$/.test(w));

  if (tokens.length > 0 && !matchedCat) {
    const keywordMatches = products.filter(p => {
      const hay = `${p.name} ${p.category} ${p.description} ${(p.features || []).join(' ')}`.toLowerCase();
      return tokens.some(t => hay.includes(t));
    });
    if (keywordMatches.length > 0) {
      matchedProds = keywordMatches;
    }
  } else if (tokens.length > 0 && matchedCat) {
    const refined = matchedProds.filter(p => {
      const hay = `${p.name} ${p.description} ${(p.features || []).join(' ')}`.toLowerCase();
      return tokens.some(t => hay.includes(t));
    });
    if (refined.length > 0) matchedProds = refined;
  }

  if (maxPrice && maxPrice > 0) {
    matchedProds = matchedProds.filter(p => p.sellingPrice <= maxPrice);
  }

  if (/\b(find product|browse|recommend|popular|trending|featured|top rated)\b/i.test(q) || matchedCat || maxPrice || (matchedProds.length > 0 && matchedProds.length < products.length)) {
    const top = [...matchedProds]
      .sort((a, b) => (b.rating || 0) - (a.rating || 0))
      .slice(0, 4);

    if (top.length === 0) {
      return {
        reply: `I couldn't find products matching those exact criteria${maxPrice ? ` under ${formatINR(maxPrice)}` : ''}. Our prices range from **₹1,849** to **₹18,495** across 6 departments: Clothing, Electronics, Footwear, Accessories, Beauty, and Home Appliances.\n\nVisit the [Shop Page](shop.html) to filter all **${products.length} products**!`,
        suggestions: ['Best Offers', 'Clothing', 'Electronics']
      };
    }

    const intro = matchedCat
      ? `Here are top **${matchedCat.cat}** picks${maxPrice ? ` under ${formatINR(maxPrice)}` : ''}:`
      : maxPrice
        ? `Here are great ShopEase products under **${formatINR(maxPrice)}**:`
        : `Here are popular ShopEase products you might love:`;

    return {
      reply: `${intro}\n\n${top.map(formatProdLine).join('\n')}\n\nExplore all **${products.length}** items in our [Shop Catalog](shop.html)!`,
      suggestions: ['Best Offers', 'My Cart', 'Order Help']
    };
  }

  // 8. Greeting / About ShopEase / General fallback
  return {
    reply: `Hi${grounded.userName ? ` ${grounded.userName.split(' ')[0]}` : ''}! I'm your **ShopEase AI Shopping Assistant**. We offer **${products.length} curated products** across 6 categories (Clothing, Electronics, Footwear, Accessories, Beauty, and Home Appliances) — all priced in **Indian Rupees (₹)**.\n\nI can help you:\n• Find products or recommendations (e.g., *"electronics under ₹10,000"*)\n• Check active coupons (\`SAVE10\`, \`WELCOME20\`, \`FREESHIP\`)\n• Review your Cart, Wishlist, or Order status\n• Answer delivery, payment, and 30-day return questions\n\nWhat would you like to explore?`,
    suggestions: ['Find Products', 'Best Offers', 'My Cart', 'Order Help']
  };
}

// ============================================================================
// HTTP SERVER ROUTER
// ============================================================================
const server = http.createServer(async (req, res) => {
  const parsedUrl = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  let pathname = decodeURIComponent(parsedUrl.pathname);

  // --------------------------------------------------------------------------
  // 1. ROLE-BASED AUTHENTICATION API
  // --------------------------------------------------------------------------
  if (pathname === '/api/auth/session' && req.method === 'GET') {
    const session = getAuthSession(req);
    if (!session) {
      sendJson(res, 200, { authenticated: false, role: null, user: null });
      return;
    }
    sendJson(res, 200, {
      authenticated: true,
      role: session.role,
      user: {
        id: session.sub,
        name: session.name,
        email: session.email,
        displayRole: session.displayRole,
        role: session.role
      }
    });
    return;
  }

  if (pathname === '/api/auth/logout' && req.method === 'POST') {
    sendJson(res, 200, { success: true, message: 'Logged out successfully.' }, {
      'Set-Cookie': clearCookieHeader()
    });
    return;
  }

  if (pathname === '/api/auth/user/login' && req.method === 'POST') {
    try {
      const body = await readJsonBody(req);
      const email = String(body.email || '').trim().toLowerCase();
      const password = String(body.password || '');

      if (!email || !password) {
        sendJson(res, 400, { success: false, message: 'Email and password are required.' });
        return;
      }

      // Prevent admins or non-users from using user endpoint if they are solely admin
      const isAdminEmail = adminStore.some(a => a.email.toLowerCase() === email);
      if (isAdminEmail) {
        sendJson(res, 403, { success: false, message: 'Administrator accounts must sign in using the Admin Login portal.' });
        return;
      }

      let found = userStore.find(u => u.email.toLowerCase() === email && u.password === password);
      // Support demo users registered in client localStorage synced optionally
      if (!found && body.clientUser && body.clientUser.email && body.clientUser.email.toLowerCase() === email) {
        found = {
          id: body.clientUser.id || Date.now(),
          name: body.clientUser.name || 'Customer',
          email,
          status: body.clientUser.status || 'active',
          role: 'customer',
          authRole: 'USER'
        };
      }

      if (!found) {
        sendJson(res, 401, { success: false, message: 'Invalid email address or password. Try alex@example.com / password123' });
        return;
      }

      if (found.status === 'deactivated') {
        sendJson(res, 403, { success: false, message: 'This account has been deactivated by the administrator.' });
        return;
      }

      const token = signToken({
        sub: found.id,
        email: found.email,
        name: found.name,
        role: 'USER',
        displayRole: found.role || 'customer'
      }, 24 * 60 * 60 * 1000);

      sendJson(res, 200, {
        success: true,
        role: 'USER',
        token,
        user: {
          id: found.id,
          name: found.name,
          email: found.email,
          phone: found.phone || '',
          address: found.address || '',
          city: found.city || '',
          state: found.state || '',
          pincode: found.pincode || '',
          status: found.status || 'active',
          role: found.role || 'customer',
          authRole: 'USER'
        }
      }, { 'Set-Cookie': buildCookieHeader(token, 24 * 60 * 60) });
    } catch (err) {
      sendJson(res, 400, { success: false, message: err.message });
    }
    return;
  }

  if (pathname === '/api/auth/user/register' && req.method === 'POST') {
    try {
      const body = await readJsonBody(req);
      const name = String(body.name || '').trim();
      const email = String(body.email || '').trim().toLowerCase();
      const password = String(body.password || '');

      if (!name || !email || password.length < 6) {
        sendJson(res, 400, { success: false, message: 'Name, valid email, and password (min 6 characters) are required.' });
        return;
      }

      if (adminStore.some(a => a.email.toLowerCase() === email) || userStore.some(u => u.email.toLowerCase() === email)) {
        sendJson(res, 409, { success: false, message: 'An account with this email already exists.' });
        return;
      }

      const newUser = {
        id: Date.now(),
        name,
        email,
        password,
        phone: String(body.phone || ''),
        address: String(body.address || ''),
        city: String(body.city || ''),
        state: String(body.state || ''),
        pincode: String(body.pincode || ''),
        status: 'active',
        role: 'customer',
        authRole: 'USER',
        createdAt: new Date().toISOString()
      };
      userStore.push(newUser);

      const token = signToken({
        sub: newUser.id,
        email: newUser.email,
        name: newUser.name,
        role: 'USER',
        displayRole: 'customer'
      }, 24 * 60 * 60 * 1000);

      sendJson(res, 201, {
        success: true,
        role: 'USER',
        token,
        user: {
          id: newUser.id,
          name: newUser.name,
          email: newUser.email,
          phone: newUser.phone,
          status: 'active',
          role: 'customer',
          authRole: 'USER'
        }
      }, { 'Set-Cookie': buildCookieHeader(token, 24 * 60 * 60) });
    } catch (err) {
      sendJson(res, 400, { success: false, message: err.message });
    }
    return;
  }

  if (pathname === '/api/auth/admin/login' && req.method === 'POST') {
    try {
      const body = await readJsonBody(req);
      const email = String(body.email || '').trim().toLowerCase();
      const password = String(body.password || '');
      const remember = body.remember !== false;
      const clientKey = req.socket?.remoteAddress || 'local';

      const attempts = adminLoginAttempts.get(clientKey) || { count: 0, lockedUntil: 0 };
      const now = Date.now();
      if (attempts.lockedUntil && now < attempts.lockedUntil) {
        const remainingSec = Math.ceil((attempts.lockedUntil - now) / 1000);
        sendJson(res, 429, {
          success: false,
          locked: true,
          message: `Too many failed attempts. Security lockout active for ${remainingSec}s.`
        });
        return;
      }

      if (!email || !password) {
        sendJson(res, 400, { success: false, message: 'Admin email and password are required.' });
        return;
      }

      // Check if a normal customer tried logging in as admin
      const isNormalUser = userStore.some(u => u.email.toLowerCase() === email);
      const foundAdmin = adminStore.find(a => a.email.toLowerCase() === email && a.password === password);

      if (!foundAdmin) {
        attempts.count += 1;
        if (attempts.count >= 5) {
          attempts.lockedUntil = now + 30 * 1000;
          adminLoginAttempts.set(clientKey, attempts);
          sendJson(res, 429, {
            success: false,
            locked: true,
            message: 'Too many failed login attempts. Account temporarily locked for 30 seconds.'
          });
          return;
        }
        adminLoginAttempts.set(clientKey, attempts);

        if (isNormalUser) {
          sendJson(res, 403, {
            success: false,
            message: `Access denied: Customer accounts do not have administrator privileges. (${5 - attempts.count} attempts remaining).`
          });
          return;
        }

        sendJson(res, 401, {
          success: false,
          message: `Invalid admin credentials. (${5 - attempts.count} attempts remaining).`
        });
        return;
      }

      adminLoginAttempts.set(clientKey, { count: 0, lockedUntil: 0 });
      const ttlMs = remember ? 7 * 24 * 60 * 60 * 1000 : 8 * 60 * 60 * 1000;
      const token = signToken({
        sub: foundAdmin.id,
        email: foundAdmin.email,
        name: foundAdmin.name,
        role: 'ADMIN',
        displayRole: foundAdmin.role
      }, ttlMs);

      sendJson(res, 200, {
        success: true,
        role: 'ADMIN',
        token,
        message: `Welcome, ${foundAdmin.name}!`,
        session: {
          token,
          adminId: foundAdmin.id,
          name: foundAdmin.name,
          email: foundAdmin.email,
          role: foundAdmin.role,
          authRole: 'ADMIN',
          department: foundAdmin.department,
          avatar: foundAdmin.avatar,
          loginTime: new Date().toISOString(),
          expiresAt: new Date(Date.now() + ttlMs).toISOString()
        }
      }, { 'Set-Cookie': buildCookieHeader(token, Math.floor(ttlMs / 1000)) });
    } catch (err) {
      sendJson(res, 400, { success: false, message: err.message });
    }
    return;
  }

  // --------------------------------------------------------------------------
  // 2. PROTECTED ADMIN API ROUTES
  // --------------------------------------------------------------------------
  if (pathname.startsWith('/api/admin/')) {
    const session = getAuthSession(req);
    if (!session) {
      sendJson(res, 401, { error: 'Authentication required. Please sign in as Administrator.' });
      return;
    }
    if (session.role !== 'ADMIN') {
      sendJson(res, 403, { error: 'Forbidden: Only authorized administrators can access admin resources.' });
      return;
    }

    if (pathname === '/api/admin/overview' && req.method === 'GET') {
      const { PRODUCTS, CATEGORIES } = loadCatalog();
      sendJson(res, 200, {
        admin: { id: session.sub, name: session.name, email: session.email, role: session.displayRole },
        counts: {
          products: PRODUCTS.length,
          categories: CATEGORIES.length,
          users: userStore.length,
          orders: orderStore.length
        }
      });
      return;
    }

    if (pathname === '/api/admin/orders' && req.method === 'GET') {
      sendJson(res, 200, { orders: orderStore });
      return;
    }

    sendJson(res, 404, { error: 'Admin endpoint not found' });
    return;
  }

  // --------------------------------------------------------------------------
  // 3. AI CHATBOT ENDPOINT (/api/chat)
  // --------------------------------------------------------------------------
  if (pathname === '/api/chat' && req.method === 'POST') {
    try {
      const body = await readJsonBody(req);
      const message = String(body.message || '').trim();
      if (!message) {
        sendJson(res, 400, { success: false, message: 'Please enter a message.' });
        return;
      }

      const grounded = buildGroundedContext(body.context, message);
      const session = getAuthSession(req);
      if (session && session.role === 'USER' && !grounded.userEmail) {
        grounded.userEmail = session.email;
        grounded.userName = session.name;
      }

      try {
        const aiResult = await callRealAiProvider(message, body.history, grounded);
        if (aiResult && aiResult.reply) {
          sendJson(res, 200, {
            success: true,
            reply: aiResult.reply,
            source: aiResult.provider,
            aiConfigured: true
          });
          return;
        }
      } catch (aiErr) {
        console.warn('AI provider fallback triggered:', aiErr.message);
      }

      // Friendly grounded fallback when AI API is not configured or unavailable
      const fallback = generateGroundedFallbackReply(message, grounded);
      sendJson(res, 200, {
        success: true,
        reply: fallback.reply,
        suggestions: fallback.suggestions,
        source: 'shopease-assistant',
        aiConfigured: false
      });
    } catch (err) {
      sendJson(res, 200, {
        success: true,
        reply: "I'm here to help with ShopEase products, INR (₹) pricing, offers, cart, wishlist, and orders! Could you try rephrasing your question?",
        suggestions: ['Find Products', 'Best Offers', 'My Cart', 'Order Help'],
        source: 'shopease-assistant',
        aiConfigured: false
      });
    }
    return;
  }

  // --------------------------------------------------------------------------
  // 4. EXISTING STOREFRONT API ENDPOINTS (INR Currency, Products, Orders)
  // --------------------------------------------------------------------------
  if (pathname === '/api/currency') {
    res.writeHead(200, {
      'Content-Type': 'application/json',
      'Access-Control-Allow-Origin': '*'
    });
    res.end(JSON.stringify({
      currency: 'INR',
      symbol: '₹',
      code: 'INR',
      locale: 'en-IN',
      exchangeRate: 92.48,
      exchangeRateSource: 'FBIL / RBI Benchmark Exchange Rate (1 USD = ₹92.48)',
      freeShippingThreshold: 5000,
      standardShippingFee: 924,
      taxRate: 0.05
    }, null, 2));
    return;
  }

  if (pathname === '/api/products') {
    try {
      const { PRODUCTS } = loadCatalog();
      res.writeHead(200, {
        'Content-Type': 'application/json',
        'Access-Control-Allow-Origin': '*'
      });
      res.end(JSON.stringify({
        currency: 'INR',
        symbol: '₹',
        total: PRODUCTS.length,
        products: PRODUCTS
      }, null, 2));
      return;
    } catch (e) {
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: e.message }));
      return;
    }
  }

  if (pathname.startsWith('/api/products/')) {
    const id = parseInt(pathname.split('/').pop(), 10);
    try {
      const { PRODUCTS } = loadCatalog();
      const prod = PRODUCTS.find(p => p.id === id);
      if (prod) {
        res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
        res.end(JSON.stringify({ currency: 'INR', symbol: '₹', product: prod }, null, 2));
      } else {
        res.writeHead(404, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Product not found' }));
      }
      return;
    } catch (e) {
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: e.message }));
      return;
    }
  }

  if (pathname === '/api/orders' && req.method === 'POST') {
    let body = '';
    req.on('data', chunk => { body += chunk; });
    req.on('end', () => {
      try {
        const orderData = JSON.parse(body || '{}');
        orderData.currency = 'INR';
        orderData.currencySymbol = '₹';
        orderData.orderId = orderData.orderId || ('SE-' + Math.floor(100000 + Math.random() * 900000));
        orderData.createdAt = orderData.createdAt || new Date().toISOString();
        orderData.status = orderData.status || 'Processing';
        orderStore.unshift(orderData);
        res.writeHead(201, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
        res.end(JSON.stringify({ success: true, message: 'Order created successfully in INR', order: orderData }, null, 2));
      } catch (err) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Invalid order JSON payload' }));
      }
    });
    return;
  }

  // --------------------------------------------------------------------------
  // 5. STATIC PAGE SERVING & BACKEND ADMIN PAGE GUARD
  // --------------------------------------------------------------------------
  if (pathname === '/' || pathname === '') {
    pathname = '/index.html';
  }

  // Protect Admin Dashboard route on backend (supports /admin and /admin.html)
  if (pathname === '/admin' || pathname === '/admin.html') {
    const session = getAuthSession(req);
    if (!session) {
      res.writeHead(302, { Location: '/admin-login.html?reason=auth_required' });
      res.end();
      return;
    }
    if (session.role !== 'ADMIN') {
      res.writeHead(403, { 'Content-Type': 'text/html; charset=UTF-8', 'Cache-Control': 'no-store' });
      res.end(`
        <!DOCTYPE html>
        <html lang="en">
        <head>
          <meta charset="UTF-8">
          <meta name="viewport" content="width=device-width, initial-scale=1.0">
          <title>403 Access Denied - ShopEase</title>
          <link href="https://cdn.jsdelivr.net/npm/bootstrap@5.3.2/dist/css/bootstrap.min.css" rel="stylesheet">
          <link rel="stylesheet" href="css/style.css">
        </head>
        <body class="d-flex align-items-center justify-content-center min-vh-100 p-3">
          <div class="auth-card text-center">
            <div class="mb-3" style="font-size: 2.5rem; color: #AD647D;">&#128274;</div>
            <h3 class="fw-bold mb-2">Administrator Access Only</h3>
            <p class="text-muted small mb-4">
              Your current session does not have <strong>ADMIN</strong> privileges. Normal customer accounts cannot access the Admin Dashboard.
            </p>
            <div class="d-flex flex-column gap-2">
              <a href="admin-login.html?reason=unauthorized" class="btn btn-primary rounded-pill fw-semibold">Go to Admin Login</a>
              <a href="index.html" class="btn btn-outline-primary rounded-pill fw-semibold">Back to Home</a>
            </div>
          </div>
        </body>
        </html>
      `);
      return;
    }
  }

  // Resolve file path safely
  let filePath = path.join(ROOT_DIR, pathname);

  if (!path.extname(filePath) && fs.existsSync(filePath + '.html')) {
    filePath += '.html';
  }

  if (!filePath.startsWith(ROOT_DIR)) {
    res.writeHead(403, { 'Content-Type': 'text/plain' });
    res.end('403 Forbidden');
    return;
  }

  fs.stat(filePath, (err, stats) => {
    if (err || !stats.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/html; charset=UTF-8' });
      res.end(`
        <!DOCTYPE html>
        <html>
        <head><title>404 Not Found - ShopEase</title></head>
        <body style="font-family: sans-serif; text-align: center; padding: 50px; background: #FFF0F5; color: #333333;">
          <h2 style="color: #AD647D;">404 - Page Not Found</h2>
          <p>The requested URL <code>${escapeHtml(pathname)}</code> was not found.</p>
          <a href="/index.html" style="color: #AD647D; font-weight: bold;">Return to ShopEase Home</a>
        </body>
        </html>
      `);
      return;
    }

    const ext = path.extname(filePath).toLowerCase();
    const contentType = MIME_TYPES[ext] || 'application/octet-stream';

    res.writeHead(200, {
      'Content-Type': contentType,
      'Cache-Control': 'no-cache'
    });

    const stream = fs.createReadStream(filePath);
    stream.pipe(res);
  });
});

if (require.main === module) {
  server.listen(PORT, () => {
    console.log(`====================================================`);
    console.log(`🛒 ShopEase E-Commerce Website is running!`);
    console.log(`📍 Local URL: http://localhost:${PORT}`);
    console.log(`📂 Document Root: ${ROOT_DIR}`);
    console.log(`🤖 AI Provider: ${process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY ? 'Gemini API Configured' : (process.env.OPENAI_API_KEY ? 'OpenAI API Configured' : 'Smart Storefront Fallback Mode (Set GEMINI_API_KEY or OPENAI_API_KEY in .env)')}`);
    console.log(`Press Ctrl+C to terminate.`);
    console.log(`====================================================`);
  });
}

module.exports = { server, signToken, verifyToken, buildGroundedContext, generateGroundedFallbackReply };
