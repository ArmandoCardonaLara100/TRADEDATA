/** Community rules (Part 4, spec 4.1.1). The version must match public.community_rules_version(). */
export const RULES_VERSION='2026-12-22';
export const RULES={
 es:['Comparte tu proceso, no promesas. Prohibido prometer ganancias o garantizar resultados.',
  'No vendas señales, cursos, cuentas ni "mentorías" en la comunidad ni por mensaje.',
  'Nada de enlaces de afiliado, de referidos ni de grupos externos (Telegram, WhatsApp).',
  'Respeto: sin insultos, acoso ni discriminación.',
  'No pidas ni compartas contraseñas, datos de tu broker ni dinero.',
  'Los resultados que muestres deben venir de tu diario de TradeData (verificados) o decir claramente "no verificado".'],
 en:['Share your process, not promises. Promising profits or guaranteeing results is not allowed.',
  'Do not sell signals, courses, accounts or "mentoring", in the community or by message.',
  'No affiliate or referral links and no external groups (Telegram, WhatsApp).',
  'Respect: no insults, harassment or discrimination.',
  'Do not ask for or share passwords, broker details or money.',
  'Any results you show must come from your TradeData journal (verified) or say clearly "not verified".'],
} as const;
export const REPORT_REASONS=['spam','scam','signals','harassment','hate','private_data','impersonation','other'] as const;
export const METHODOLOGIES=['smc_ict','price_action','scalping','swing','order_flow','other'] as const;
export const MARKETS=['forex','indices','commodities','crypto','stocks','futures','options'] as const;
export const PROFILE_METRICS=['trades','win_rate','avg_r','profit_factor','max_drawdown','r_curve'] as const;
export const PERIODS=['all','ytd','12m','6m','3m'] as const;
