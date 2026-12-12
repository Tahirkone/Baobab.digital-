alter table public.app_settings
  add column if not exists whatsapp_phone text not null default '',
  add column if not exists whatsapp_business_name text not null default 'CYBER',
  add column if not exists whatsapp_greeting text not null default 'Bonjour, bienvenue chez CYBER. Comment pouvons-nous vous aider ?',
  add column if not exists whatsapp_hours text not null default '',
  add column if not exists whatsapp_absence_message text not null default '';
