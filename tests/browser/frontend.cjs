const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { chromium } = require('playwright');

const html = fs.readFileSync('dist/index.html');
const root = path.resolve('dist');
const project = new URL(process.env.VITE_SUPABASE_URL ?? 'https://example.supabase.co');

const staticServer = http.createServer((req, res) => {
  const pathname = new URL(req.url, 'http://localhost').pathname;
  const file = path.join(root, pathname === '/' ? 'index.html' : pathname);
  fs.readFile(file, (err, bytes) => {
    if (err) {
      res.writeHead(404).end();
      return;
    }
    res.setHeader('Content-Type', ({
      '.html': 'text/html',
      '.js': 'text/javascript',
      '.css': 'text/css',
    })[path.extname(file)] ?? 'application/octet-stream');
    res.end(bytes);
  });
});

const id = '00000000-0000-4000-8000-000000000001';
const city = '00000000-0000-4000-8000-000000000002';
const paid = {
  kind: 'courier',
  entity_id: id,
  entity_label: 'Motoboy de teste',
  local_day: '2026-12-01',
  period_end: '2026-12-07',
  expected_day: '2026-12-08',
  paid: true,
  total_cents: 3600,
  delivery_count: 6,
  paid_at: '2026-12-08T12:00:00Z',
};
const receipt = {
  receipt_id: id,
  period_start: paid.local_day,
  period_end: paid.period_end,
  total_cents: 3600,
  delivery_count: 6,
  reference: 'PIX-TESTE',
  paid_at: paid.paid_at,
  acknowledged_at: null,
  confirmation_text: 'Confirmo que recebi do EntregAqui o valor integral do repasse identificado neste comprovante.',
};
const plannedTariff = {
  included_meters: 5000,
  courier_base_cents: 400,
  platform_cents: 200,
  courier_per_km_cents: 200,
  rain_cents: 50,
  peak_cents: 70,
  quote_valid_seconds: 300,
  split_distance_overage: true,
};
const out = 'test-results/capturas';
fs.mkdirSync(out, { recursive: true });
const b64 = data => Buffer.from(JSON.stringify(data)).toString('base64url');

async function fixture(browser, origin, role) {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    locale: 'pt-BR',
    isMobile: true,
    hasTouch: true,
  });
  const page = await context.newPage();
  const calls = [];
  let acknowledged = false;

  await page.route(project.origin + '/**', async route => {
    const req = route.request();
    const url = new URL(req.url());
    const rpc = url.pathname.split('/').at(-1);
    const body = req.postDataJSON() ?? {};
    calls.push(rpc);

    let data = null;
    if (url.pathname.endsWith('/ea_profiles')) data = { display_name: 'Conta de teste' };
    if (url.pathname.endsWith('/ea_cities')) {
      data = [{ id: city, name: 'Meridiano', state_code: 'SP', ibge_code: '3529608', enabled: true }];
    }

    const responses = {
      ea_has_admin_permission: role === 'admin',
      ea_registration_options: { cities: [{ id: city, label: 'Meridiano · SP' }], registrations: [] },
      ea_list_pending_registrations: [],
      ea_my_store_orders: {
        stores: role === 'store' ? [{ id, trade_name: 'Loja de teste', city: 'Meridiano', state_code: 'SP', enabled: true }] : [],
        orders: [],
      },
      ea_courier_work: {
        registration_status: role === 'courier' ? 'approved' : null,
        offers: role === 'courier' ? [{
          id, city: 'Meridiano', expires_at: '2026-12-10T13:00:00Z', distance_meters: 5700, earnings_cents: 470,
        }] : [],
        active: [],
      },
      ea_daily_finance_details: [],
      ea_period_finance_details: [],
      ea_period_finance: role === 'courier' && body.p_paid ? [paid] : [],
      ea_finance_week_rules: [
        { kind: 'store', start_weekday: 1, pay_weekday: 1, scheduled: false },
        { kind: 'courier', start_weekday: 2, pay_weekday: 2, scheduled: false },
      ],
      ea_city_tariff: { tariff: plannedTariff, surcharges: { rain_enabled: false, peak_enabled: false } },
      ea_book_delivery: id,
      ea_accept_offer: id,
      'ea-store-quote': {
        quote_id: id, total_cents: 740, distance_meters: 5700,
        expires_at: new Date(Date.now() + 600000).toISOString(),
      },
      ea_courier_receipts: [{ ...receipt, acknowledged_at: acknowledged ? paid.paid_at : null }],
      ea_acknowledge_courier_receipt: paid.paid_at,
    };

    if (Object.hasOwn(responses, rpc)) data = responses[rpc];
    if (rpc === 'ea_acknowledge_courier_receipt') acknowledged = true;
    await route.fulfill({ json: data, headers: { 'access-control-allow-origin': '*' } });
  });

  if (role) {
    const now = Math.floor(Date.now() / 1000);
    const token = b64({ alg: 'HS256', typ: 'JWT' }) + '.' +
      b64({ sub: id, exp: now + 3600, iat: now, role: 'authenticated', aal: 'aal2' }) + '.fixture';

    await page.addInitScript(({ storage, session }) => localStorage.setItem(storage, JSON.stringify(session)), {
      storage: 'sb-' + project.hostname.split('.')[0] + '-auth-token',
      session: {
        access_token: token,
        refresh_token: 'fixture',
        expires_in: 3600,
        expires_at: now + 3600,
        token_type: 'bearer',
        user: { id, email: 'teste@example.invalid', app_metadata: {}, user_metadata: {}, aud: 'authenticated' },
      },
    });
  }

  await page.goto(origin);
  return { page, context, calls };
}

(async () => {
  assert.ok(html.toString().includes('EntregAqui'));
  await new Promise(resolve => staticServer.listen(0, '127.0.0.1', resolve));
  const origin = 'http://127.0.0.1:' + staticServer.address().port;
  const browser = await chromium.launch(process.env.EA_CHROMIUM_PATH
    ? { executablePath: process.env.EA_CHROMIUM_PATH, args: ['--no-sandbox'] }
    : {});

  try {
    const publicPage = await fixture(browser, origin, null);
    await publicPage.page.getByRole('heading', { name: 'Entrar' }).waitFor();
    await publicPage.page.screenshot({ path: out + '/01-login-celular.png', fullPage: true });
    await publicPage.page.getByRole('button', { name: 'Criar conta' }).click();
    await publicPage.page.getByRole('heading', { name: 'Criar conta' }).waitFor();
    await publicPage.page.screenshot({ path: out + '/02-criar-conta.png', fullPage: true });
    await publicPage.page.getByRole('button', { name: 'Esqueci a senha' }).click();
    await publicPage.page.getByRole('heading', { name: 'Recuperar senha' }).waitFor();
    await publicPage.context.close();

    const store = await fixture(browser, origin, 'store');
    await store.page.getByRole('button', { name: 'Pedidos', exact: true }).click();
    await store.page.getByLabel('Endereço de coleta').fill('Rua de Teste, 10');
    await store.page.getByLabel('Endereço de entrega').fill('Rua de Teste, 200');
    await store.page.getByRole('button', { name: 'Calcular frete' }).click();
    await store.page.getByRole('button', { name: 'Confirmar e reservar crédito' }).waitFor();
    await store.page.getByRole('heading', { name: 'Pedidos da loja' }).locator('..')
      .screenshot({ path: out + '/03-loja-cotacao.png' });
    await store.page.getByRole('button', { name: 'Confirmar e reservar crédito' }).click();
    await store.page.getByText('Pedido registrado.', { exact: false }).waitFor();
    await store.context.close();

    const admin = await fixture(browser, origin, 'admin');
    await admin.page.getByRole('button', { name: 'Administração', exact: true }).click();
    const tariff = admin.page.getByRole('heading', { name: 'Tarifas por cidade' }).locator('..');
    await tariff.getByLabel('Cidade').selectOption(city);
    await tariff.getByRole('button', { name: 'Alterar', exact: true }).click();
    await tariff.getByLabel('Ativar adicional de chuva').check();
    assert.equal(admin.calls.includes('ea_save_city_tariff'), false);
    await tariff.screenshot({ path: out + '/04-adm-tarifa.png' });
    await tariff.getByRole('button', { name: 'Cancelar' }).click();
    assert.equal(admin.calls.includes('ea_save_city_tariff'), false);
    await admin.context.close();

    const courier = await fixture(browser, origin, 'courier');
    await courier.page.getByRole('button', { name: 'Corridas', exact: true }).click();
    const motoboy = courier.page.getByRole('heading', { name: 'Painel do motoboy' }).locator('..');
    await motoboy.getByRole('button', { name: 'Aceitar' }).waitFor();
    await motoboy.screenshot({ path: out + '/05-motoboy-oferta.png' });
    await motoboy.getByRole('button', { name: 'Aceitar' }).click();
    assert.ok(courier.calls.includes('ea_accept_offer'));

    await courier.page.getByRole('button', { name: 'Pagamentos', exact: true }).click();
    const finance = courier.page.getByRole('heading', { name: 'Meus pagamentos' }).locator('..');
    await finance.getByRole('button', { name: 'Pagos', exact: true }).click();
    await finance.getByRole('button', { name: /Motoboy de teste/ }).click();
    await finance.getByRole('button', { name: 'Recebi o repasse' }).click();
    await finance.screenshot({ path: out + '/06-motoboy-aceite.png' });
    await finance.getByRole('button', { name: 'Confirmar recebimento' }).click();
    await finance.getByText('Recebimento confirmado em', { exact: false }).waitFor();
    await finance.screenshot({ path: out + '/07-motoboy-confirmado.png' });
    await courier.context.close();

    console.log('PASS: login, cadastro, recuperação, cotação, confirmação, rascunho ADM, oferta e aceite de repasse (API simulada)');
  } finally {
    await browser.close();
  }
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
}).finally(() => staticServer.close());
