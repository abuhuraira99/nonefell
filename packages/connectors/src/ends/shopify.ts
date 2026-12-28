import {
  need,
  readJson,
  timeOf,
  Trouble,
  type Ask,
  type End,
  type Json,
  type Settings,
} from '../contract.ts';

const VERSION = '2026-10';

/** Orders from a Shopify shop. Read only: an order is never written back to a shop. */
export const shopify: End = {
  id: 'shopify',
  name: 'Shopify orders',
  tried: 'real',
  readOnly: 'read_orders',
  settleMs: 5_000,
  settings: [
    { name: 'shop', label: 'Shop address', example: 'my-shop.myshopify.com' },
    {
      name: 'clientId',
      label: 'Client ID',
      optional: true,
      help: 'From the Dev Dashboard, for your own shops. The app also has to ask for protected customer data, under Settings, Access requests',
    },
    { name: 'clientSecret', label: 'Client secret', secret: true, optional: true },
    {
      name: 'key',
      label: 'Access token',
      secret: true,
      optional: true,
      help: 'If you already have one, this is enough',
    },
  ],
  protection: () => ({ kind: 'none', words: 'Nonefell never writes orders into a shop' }),

  async list(s, ask, { since, cursor }) {
    const asked = ask.now();
    const query = `query($after: String, $q: String) {
      orders(first: 100, after: $after, query: $q, sortKey: UPDATED_AT) {
        pageInfo { hasNextPage endCursor }
        nodes {
          id name email createdAt updatedAt displayFinancialStatus sourceName test cancelledAt
          billingAddress { firstName lastName }
          totalPriceSet { shopMoney { amount currencyCode } }
          subtotalPriceSet { shopMoney { amount } }
          lineItems(first: 100) { nodes { sku title quantity } }
        }
      }
    }`;
    const body = await call(s, ask, query, {
      after: cursor ?? null,
      q: since > 0 ? `updated_at:>='${new Date(since).toISOString()}'` : null,
    });
    const page = body['orders'] as {
      pageInfo: { hasNextPage: boolean; endCursor: string };
      nodes: Json[];
    };
    const rows = page.nodes.map((n) => ({
      id: String(n['id']),
      at: timeOf(n['createdAt']),
      row: tidy(n),
    }));
    return page.pageInfo.hasNextPage
      ? { rows, cursor: page.pageInfo.endCursor }
      : { rows, readThrough: asked };
  },
};

/** Short names, so that a promise reads well. */
function tidy(n: Json): Json {
  const money = (v: unknown): string | undefined =>
    (v as { shopMoney?: { amount?: string } } | null)?.shopMoney?.amount;
  // The customer field needs a second permission, read_customers. The address doesn't.
  const customer = n['billingAddress'] as { firstName?: string; lastName?: string } | null;
  return {
    number: n['name'],
    email: n['email'],
    status: String(n['displayFinancialStatus'] ?? '').toLowerCase(),
    channel: n['sourceName'],
    customer: [customer?.firstName, customer?.lastName].filter(Boolean).join(' '),
    total: money(n['totalPriceSet']),
    subtotal: money(n['subtotalPriceSet']),
    currency: (n['totalPriceSet'] as { shopMoney?: { currencyCode?: string } } | null)?.shopMoney
      ?.currencyCode,
    cancelled: n['cancelledAt'] !== null,
    test: n['test'],
    line_items: (n['lineItems'] as { nodes?: Json[] } | null)?.nodes ?? [],
  };
}

async function call(s: Settings, ask: Ask, query: string, variables: Json): Promise<Json> {
  const shop = need(s, 'shop')
    .replace(/^https?:\/\//, '')
    .replace(/\/.*$/, '');
  if (!/^[\w-]+\.myshopify\.com$/.test(shop))
    throw new Trouble('answer', 'The shop address has to end in .myshopify.com');
  const token = s['key'] || (await exchange(shop, s, ask));
  const { body } = await readJson(ask, `https://${shop}/admin/api/${VERSION}/graphql.json`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-shopify-access-token': token },
    body: JSON.stringify({ query, variables }),
  });
  const answer = body as {
    data?: Json;
    errors?: { message?: string; extensions?: { code?: string } }[];
  };
  // GraphQL says 200 even when it says no. That is exactly the trap this product is about.
  if (answer.errors?.length) {
    const code = answer.errors[0]?.extensions?.code;
    if (/not approved to access/i.test(answer.errors[0]?.message ?? ''))
      throw new Trouble(
        'login',
        'Shopify doesn’t show orders to this app yet. In the Dev Dashboard open the app, then Settings, Access requests, Protected customer data. Choose customer data, names and email',
      );
    if (code === 'THROTTLED')
      throw new Trouble('limit', 'Shopify asked to slow down', ask.now() + 5_000);
    throw new Trouble(
      code === 'ACCESS_DENIED' ? 'login' : 'answer',
      `Shopify refused the question${code ? ` (${code})` : ''}`,
    );
  }
  return answer.data ?? {};
}

async function exchange(shop: string, s: Settings, ask: Ask): Promise<string> {
  const { body } = await readJson(ask, `https://${shop}/admin/oauth/access_token`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      client_id: need(s, 'clientId'),
      client_secret: need(s, 'clientSecret'),
      grant_type: 'client_credentials',
    }),
  });
  const token = (body as Json)['access_token'];
  if (typeof token !== 'string')
    throw new Trouble('login', 'Shopify didn’t accept the client ID and secret');
  return token;
}
