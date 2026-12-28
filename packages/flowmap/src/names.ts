/** Turns type names into the words people use for the same thing. */

const SPELL: Record<string, string> = {
  googlesheets: 'Google Sheets',
  'google-sheets': 'Google Sheets',
  googledrive: 'Google Drive',
  googlecalendar: 'Google Calendar',
  googledocs: 'Google Docs',
  googlecontacts: 'Google Contacts',
  googlebigquery: 'BigQuery',
  gmail: 'Gmail',
  hubspot: 'HubSpot',
  hubspotcrm: 'HubSpot',
  quickbooks: 'QuickBooks',
  postgres: 'Postgres',
  postgresql: 'Postgres',
  mysql: 'MySQL',
  mongodb: 'MongoDB',
  microsoftsql: 'SQL Server',
  microsoftoutlook: 'Outlook',
  microsoftexcel: 'Excel',
  microsoftteams: 'Teams',
  microsoftonedrive: 'OneDrive',
  httprequest: 'HTTP',
  http: 'HTTP',
  graphql: 'GraphQL',
  woocommerce: 'WooCommerce',
  emailsend: 'Email',
  email: 'Email',
  emailreadimap: 'Email inbox',
  aws: 'AWS',
  awss3: 'Amazon S3',
  awsses: 'Amazon SES',
  s3: 'S3',
  sendgrid: 'SendGrid',
  sendinblue: 'Brevo',
  mailchimp: 'Mailchimp',
  mailerlite: 'MailerLite',
  clickup: 'ClickUp',
  github: 'GitHub',
  gitlab: 'GitLab',
  linkedin: 'LinkedIn',
  openai: 'OpenAI',
  whatsapp: 'WhatsApp',
  youtube: 'YouTube',
  rssfeedread: 'RSS feed',
  pagerduty: 'PagerDuty',
  activecampaign: 'ActiveCampaign',
  zohocrm: 'Zoho CRM',
  nocodb: 'NocoDB',
  readwritefile: 'Files',
  ftp: 'FTP',
  ssh: 'SSH',
  util: 'Make tools',
  builtin: 'Make',
  gateway: 'Webhook',
  json: 'JSON',
  csv: 'CSV',
};

const TRAILING = /(?:Trigger|Tool)$/;

export function appName(raw: string): string {
  const bare = raw.replace(TRAILING, '');
  const known = SPELL[bare.toLowerCase()];
  if (known) return known;
  const words = bare
    .replace(/[-_]/g, ' ')
    .replace(/([a-z\d])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

export const lower = (text: string): string => text.charAt(0).toLowerCase() + text.slice(1);

export const article = (noun: string): string =>
  /^[aeiou]/i.test(noun) && !/^(?:use|uni|one)/i.test(noun) ? 'an' : 'a';

export function spaced(name: string): string {
  return name
    .replace(/[-_]/g, ' ')
    .replace(/([a-z\d])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .trim();
}

export function list(items: readonly string[], join = 'and'): string {
  if (items.length <= 1) return items[0] ?? '';
  return `${items.slice(0, -1).join(', ')} ${join} ${items.at(-1)}`;
}

export function plural(n: number, one: string, many = `${one}s`): string {
  return `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;
}

export function duration(ms: number): string {
  const s = Math.round(ms / 1000);
  if (s < 90) return plural(s, 'second');
  const m = Math.round(s / 60);
  if (m < 90) return plural(m, 'minute');
  const h = Math.round(m / 60);
  if (h < 36) return plural(h, 'hour');
  return plural(Math.round(h / 24), 'day');
}
