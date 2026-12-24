export type Outcome = 'win' | 'loss' | 'breakeven' | 'open';
export type AccountType = 'challenge' | 'funded' | 'own_capital' | 'demo';
/** 'trailing' (older rows) means trailing_intraday; see lib/analytics/drawdown. */
export type DrawdownType = 'static' | 'trailing' | 'trailing_eod' | 'trailing_intraday';
export interface AccountRule {
 phaseNumber: number | null; profitTarget: string; maxLossLimit: string;
 dailyLossLimit: string; drawdownType: DrawdownType;
}
export interface Trade {
 id: string; accountId: string; sequence: number; date: string | null;
 tradeTime: string | null; grossPnl: string | null; commission: string;
 symbol: string; riskPercent: string | null; rewardRisk: string | null;
 duration: number | null; pnl: string | null; notes: string; feelings: string;
 evidenceUrl: string; additionalEvidenceUrls: string[]; evidencePath: string; additionalEvidencePaths: string[]; strategy: string; setupGrade: '' | 'A+' | 'A' | 'B+' | 'B';
 mindset: '' | 'euphoria' | 'trust' | 'neutral' | 'fear' | 'fomo' | 'anxiety'; direction: 'long' | 'short' | '';
 session: string; tags: string; sourceRow: number | null; version: number;
 ideaId: string;
 /** Planned levels and size (trading sessions); null on older trades. */
 /** Value of a 1.0 price move for 1 lot, attached by the server from the user's instrument values (R from the stop). */
 pointValue?: number | null;
 entryPrice?: string | null; stopPrice?: string | null; targetPrice?: string | null; exitPrice?: string | null; lots?: string | null; sessionId?: string | null;
 /** Catalog instrument; null for historical symbols that are not in the catalog. */
 instrumentId?: string | null;
 /** Exact instants in UTC; closedAt is null when the closing time is unknown. */
 openedAt?: string | null; closedAt?: string | null; savedAt?: string | null;
 /** Phase of the account this trade counts in. 'review': the user must confirm it. */
 phaseId?: string | null; phaseStatus?: PhaseStatus;
 /** 'boundary_day': on the day a phase boundary falls; listed for the user to confirm. */
 phaseReview?: 'boundary_day' | null;
}
/** 'excluded': after the burn, taken out of the funded record; it stays in the journal. */
export type PhaseStatus = 'auto' | 'manual' | 'review' | 'excluded';
export interface SavedInstrument {id:string;name:string;createdAt:string;updatedAt:string;}
export interface SavedStrategy {id:string;name:string;}
export interface TradingAccount {
 id: string; name: string; currency: string; initialBalance: string;
 breakEvenBand: string; sourceSheet: string | null; baselineBreakEven: boolean;
 riskMetric: 'planned' | 'average-win'; createdAt: string;
 accountType: AccountType | null; currentPhase: number | null; rules: AccountRule[];
 color: string; defaultRiskPercent: string | null;
 /** Active stage, when the account tracks stages. */
 activeStage?: AccountStage | null;
 /** Type before its stages were tracked ('unclassified' = none); null when not recorded. */
 typeBeforeStages?: string | null;
}
export type StageKey = `phase_${number}` | 'funded' | 'breached';
export interface AccountStage {
 id: string; accountId: string; stage: string; stageOrder: number;
 /** Wall-clock 'YYYY-MM-DD HH:MM:SS', like trade date + time. */
 startedAt: string; endedAt: string | null; startingBalance: string;
 profitTargetPct: string | null; maxLossPct: string; dailyLossPct: string | null;
 drawdownType: DrawdownType; profitSplitPct: string | null; templateId: string | null; note: string;
 /** Exact boundaries in UTC, and the trades that set them. */
 startsAt?: string | null; endsAt?: string | null; startedAfterTradeId?: string | null; endedByTradeId?: string | null;
 /** The start was read in UTC because the user's time zone was never saved: the user confirms it. */
 needsZoneReview?: boolean;
 /** Minimum trading days to pass this stage; null: no minimum. */
 minTradingDays?: number | null;
}
export interface Withdrawal {
 id: string; accountId: string; stageId: string; withdrawnAt: string; date: string;
 grossProfitWithdrawn: string; amountReceived: string; balanceBefore: string; balanceAfter: string;
 resetsBalance: boolean; note: string;
}
export interface FirmTemplate {
 id: string; firm: string; program: string; note: string;
 phases: {profitTargetPct: number | null; maxLossPct: number; dailyLossPct: number | null; drawdownType: DrawdownType; minTradingDays?: number | null}[];
 funded: {profitTargetPct: number | null; maxLossPct: number; dailyLossPct: number | null; drawdownType: DrawdownType; profitSplitPct: number | null; resetsBalance: boolean; minTradingDays?: number | null};
 /** Where the values come from and when they were checked; `unverified` lists values the source does not state (e.g. 'funded.profitSplitPct'). */
 sourceName?: string; sourceUrls?: string[]; verifiedOn?: string | null; unverified?: string[]; rulesNote?: string;
}
export type CountBy = 'idea' | 'execution';
export type Units = 'usd' | 'pct' | 'r';
export type Period = 'all' | 'month' | '30d' | 'ytd';
export interface AccountGroup { id: string; name: string; accountIds: string[]; }
export interface SimulationInput {
 winProbability: number; rewardRisk: number; riskPercent: number;
 target: number; maxDrawdown: number; accounts: number; trades: number;
 trailing: boolean; seed: number; initialBalance: number;
}
export type SimulationStatus = 'passed' | 'failed' | 'unresolved';
export interface SimulationPath { values: number[]; status: SimulationStatus; maxDrawdown: number; }
export interface SimulationResult {
 input: SimulationInput; paths: SimulationPath[]; passRate: number; failRate: number;
 unresolvedRate: number; medianReturn: number; meanReturn: number; bestReturn: number;
 worstReturn: number; probabilityProfit: number; maxDrawdown: number;
 endingReturns: number[]; total: number;
}
export interface BankrollInput { accountSize: number; accounts: number; accountCost: number; withdrawals: number; withdrawalAmount: number; passRate: number; }
export type Market='asia'|'london'|'new_york';
export type Bias='bullish'|'neutral'|'bearish';
/** A watched instrument. `levels` is the legacy key-levels text; new cards use `note` and `imagePath` (chart photo). */
export interface SessionInstrument {symbol:string;bias:Bias;levels:string;instrumentId?:string|null;note?:string;imagePath?:string|null}
/** While filling the premarket, an instrument may not have a bias yet. */
export type DraftInstrument=Omit<SessionInstrument,'bias'>&{bias:Bias|null};
export interface TradingSession {
 id:string;startedAt:string;endedAt:string|null;localDate:string;markets:Market[];
 rest:number|null;focus:number|null;emotional:number|null;intention:string;rules:unknown;notes:string;
 hasScreenshot:boolean;shared:boolean;followedPlan:'yes'|'partially'|'no'|null;wentWell:string;toImprove:string;scenarios:string;
 instruments:SessionInstrument[];accounts:{accountId:string;riskPct:string|null}[];
 /** Snapshot of the template used (null: saved before templates, shown with the original format). */
 template?:import('@/lib/session-templates').TemplateBody&{id?:string}|null;
 preAnswers?:import('@/lib/session-templates').Answers;postAnswers?:import('@/lib/session-templates').Answers;
 /** Today's plan answers (checklist as adjusted that day); empty on sessions saved before the plan became editable. */
 planAnswers?:import('@/lib/session-templates').Answers;
 lesson?:string;executionRating?:number|null;postCompletedAt?:string|null;
 status?:SessionState;
}
/** Pre-market completed = session open; session completed = closed; post-market completed = reviewed. */
export type SessionState='premarket_completed'|'session_completed'|'postmarket_completed';
/** A session in the history list, with its trade count and result. */
/** A session in the history: trades, money, realized R and the journal-checkable rules (checked count, broken rule keys). */
export type SessionSummary=TradingSession&{ideas:number;executions:number;netUsd:number|null;totalR?:number|null;rulesChecked?:number;rulesBroken?:string[]};
export interface InstrumentSpec {symbol:string;pointValue:string;lotStep:string}
export type NotificationType='friend_request'|'friend_activity'|'reminder'|'news_alert'|'risk_alert'|'platform'|'community';
export interface AppNotification {id:string;type:NotificationType;payload:Record<string,unknown>;link:string;readAt:string|null;createdAt:string}
export type NotificationKind='journal'|'weekly_recap'|'premarket'|'news'|'risk'|'friend_request'|'friend_activity'|'platform'|'community_comment'|'community_reply'|'community_useful'|'community_moderation';
export interface NotificationPreference {kind:NotificationKind;enabled:boolean;time:string|null;channels:('in_app'|'email'|'browser_push')[]}
