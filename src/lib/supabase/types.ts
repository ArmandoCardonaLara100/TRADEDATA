export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.17"
  }
  public: {
    Tables: {
      session_templates: {
        Row: { created_at: string; id: string; is_default: boolean; name: string; post_blocks: Json; pre_blocks: Json; plan_blocks: Json | null; preset: string | null; updated_at: string; used_count: number; user_id: string }
        Insert: { id?: string; is_default?: boolean; name: string; post_blocks?: Json; pre_blocks?: Json; plan_blocks?: Json | null; preset?: string | null; updated_at?: string; user_id: string }
        Update: { is_default?: boolean; name?: string; post_blocks?: Json; pre_blocks?: Json; plan_blocks?: Json | null; preset?: string | null; updated_at?: string }
        Relationships: []
      }
      user_symbol_aliases: {
        Row: { user_id: string; alias: string; instrument_id: string; created_at: string }
        Insert: { alias: string; instrument_id: string; user_id?: string }
        Update: { instrument_id?: string }
        Relationships: []
      }
      import_mappings: {
        Row: { user_id: string; source: string; header_signature: string; mapping: Json; options: Json | null; updated_at: string }
        Insert: { source: string; header_signature: string; mapping: Json; options?: Json | null; user_id?: string; updated_at?: string }
        Update: { mapping?: Json; options?: Json | null; updated_at?: string }
        Relationships: []
      }
      import_jobs: {
        Row: { id: string; user_id: string; source: string; file_name: string; file_sha256: string | null; file_bytes: number | null; status: string; account_id: string | null; timezone: string | null; stats: Json; created_at: string; imported_at: string | null; undo_until: string | null }
        Insert: { source: string; file_name: string; file_sha256?: string | null; file_bytes?: number | null; status?: string; account_id?: string | null; timezone?: string | null; stats?: Json; user_id?: string }
        Update: { status?: string; account_id?: string | null; timezone?: string | null; stats?: Json }
        Relationships: []
      }
      import_rows: {
        Row: { job_id: string; row_index: number; user_id: string; raw: Json; mapped: Json | null; issues: Json; status: string; trade_id: string | null; trade_version: number | null }
        Insert: { job_id: string; row_index: number; raw: Json; mapped?: Json | null; issues?: Json; status?: string; trade_id?: string | null; user_id?: string }
        Update: { raw?: Json; mapped?: Json | null; issues?: Json; status?: string }
        Relationships: []
      }
      report_exports: {
        Row: { id: string; user_id: string; status: string; file_name: string; path: string; pages: number | null; bytes: number | null; created_at: string; completed_at: string | null }
        Insert: { file_name: string; user_id?: string }
        Update: { status?: string }
        Relationships: []
      }
      session_drafts: {
        Row: { data: Json; template_id: string | null; updated_at: string; user_id: string }
        Insert: { data?: Json; template_id?: string | null; updated_at?: string; user_id: string }
        Update: { data?: Json; template_id?: string | null; updated_at?: string }
        Relationships: []
      }
      instruments: {
        Row: { active: boolean; category: string; currencies: string[]; icon: Json; id: string; kind: string; name: string; sort_order: number; symbol: string; updated_at: string }
        Insert: { id: string; symbol: string; name: string; kind: string; category: string; icon: Json }
        Update: { active?: boolean }
        Relationships: []
      }
      instrument_favorites: {
        Row: { created_at: string; instrument_id: string; user_id: string }
        Insert: { instrument_id: string; user_id: string }
        Update: { instrument_id?: string }
        Relationships: []
      }
      notifications: {
        Row: { created_at: string; dedupe_key: string | null; id: string; link: string; payload: Json; read_at: string | null; type: string; user_id: string }
        Insert: { dedupe_key?: string | null; link?: string; payload?: Json; type: string; user_id: string }
        Update: { read_at?: string | null }
        Relationships: []
      }
      notification_preferences: {
        Row: { channels: string[]; enabled: boolean; kind: string; time: string | null; updated_at: string; user_id: string }
        Insert: { channels?: string[]; enabled: boolean; kind: string; time?: string | null; updated_at?: string; user_id: string }
        Update: { channels?: string[]; enabled?: boolean; time?: string | null; updated_at?: string }
        Relationships: []
      }
      economic_events: {
        Row: { actual: string | null; country: string; currency: string; direction: string | null; event: string; forecast: string | null; id: string; impact: string; previous: string | null; provider: string; starts_at: string; unit: string | null; updated_at: string }
        Insert: { actual?: string | null; country?: string; currency?: string; direction?: string | null; event: string; forecast?: string | null; id: string; impact: string; previous?: string | null; provider: string; starts_at: string; unit?: string | null; updated_at?: string }
        Update: { actual?: string | null; forecast?: string | null; previous?: string | null; updated_at?: string }
        Relationships: []
      }
      economic_calendar_fetches: {
        Row: { fetched_at: string; provider: string; range_end: string; range_start: string }
        Insert: { fetched_at?: string; provider: string; range_end: string; range_start: string }
        Update: { fetched_at?: string }
        Relationships: []
      }
      trading_plans: {
        Row: { intention: string; rules: Json; updated_at: string; user_id: string }
        Insert: { intention?: string; rules?: Json; updated_at?: string; user_id: string }
        Update: { intention?: string; rules?: Json; updated_at?: string; user_id?: string }
        Relationships: []
      }
      trading_sessions: {
        Row: { id: string; user_id: string; ended_at: string | null; screenshot_path: string }
        Insert: { user_id: string; local_date: string }
        Update: { ended_at?: string | null }
        Relationships: []
      }
      session_instruments: {
        Row: { bias: string; id: string; instrument_id: string | null; levels: string; note: string; image_path: string; session_id: string; sort_order: number; symbol: string; user_id: string }
        Insert: { session_id: string; symbol: string; user_id: string }
        Update: { bias?: string; levels?: string }
        Relationships: []
      }
      instrument_specs: {
        Row: { lot_step: number; point_value: number; symbol: string; updated_at: string; user_id: string }
        Insert: { lot_step?: number | string; point_value: number | string; symbol: string; updated_at?: string; user_id: string }
        Update: { lot_step?: number | string; point_value?: number | string; updated_at?: string }
        Relationships: []
      }
      account_stages: {
        Row: { account_id: string; created_at: string; daily_loss_pct: number | null; drawdown_type: string; ended_at: string | null; id: string; max_loss_pct: number; note: string; profit_split_pct: number | null; profit_target_pct: number | null; stage: string; stage_order: number; started_at: string; starting_balance: number; template_id: string | null; user_id: string }
        Insert: { account_id: string; daily_loss_pct?: number | null; drawdown_type?: string; ended_at?: string | null; max_loss_pct: number; note?: string; profit_split_pct?: number | null; profit_target_pct?: number | null; stage: string; stage_order: number; started_at: string; starting_balance: number; template_id?: string | null; user_id: string }
        Update: { ended_at?: string | null; note?: string }
        Relationships: []
      }
      withdrawals: {
        Row: { account_id: string; amount_received: number; balance_after: number; balance_before: number; created_at: string; date: string; gross_profit_withdrawn: number; id: string; note: string; resets_balance: boolean; stage_id: string; user_id: string; withdrawn_at: string }
        Insert: { account_id: string; amount_received: number; balance_after: number; balance_before: number; gross_profit_withdrawn: number; note?: string; resets_balance?: boolean; stage_id: string; user_id: string; withdrawn_at: string }
        Update: { note?: string }
        Relationships: []
      }
      firm_templates: {
        Row: { firm: string; funded: Json; id: string; note: string; phases: Json; program: string; sort_order: number }
        Insert: { firm: string; funded: Json; id: string; note?: string; phases: Json; program: string; sort_order?: number }
        Update: { note?: string }
        Relationships: []
      }
      account_groups: {
        Row: { created_at: string; id: string; name: string; updated_at: string; user_id: string }
        Insert: { created_at?: string; id?: string; name: string; updated_at?: string; user_id: string }
        Update: { created_at?: string; id?: string; name?: string; updated_at?: string; user_id?: string }
        Relationships: []
      }
      account_group_members: {
        Row: { account_id: string; group_id: string; user_id: string }
        Insert: { account_id: string; group_id: string; user_id: string }
        Update: { account_id?: string; group_id?: string; user_id?: string }
        Relationships: []
      }
      trade_ideas: {
        Row: { created_at: string; id: string; updated_at: string; user_id: string }
        Insert: { created_at?: string; id?: string; updated_at?: string; user_id: string }
        Update: { created_at?: string; id?: string; updated_at?: string; user_id?: string }
        Relationships: []
      }
      account_rules: {
        Row: {
          account_id: string
          created_at: string
          dailyLossLimit: number
          drawdownType: string
          id: string
          maxLossLimit: number
          phase_number: number | null
          profitTarget: number
          rule_kind: string
          updated_at: string
          user_id: string
        }
        Insert: {
          account_id: string
          created_at?: string
          dailyLossLimit: number
          drawdownType: string
          id?: string
          maxLossLimit: number
          phase_number?: number | null
          profitTarget: number
          rule_kind: string
          updated_at?: string
          user_id: string
        }
        Update: {
          account_id?: string
          created_at?: string
          dailyLossLimit?: number
          drawdownType?: string
          id?: string
          maxLossLimit?: number
          phase_number?: number | null
          profitTarget?: number
          rule_kind?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "account_rules_account_id_user_id_fkey"
            columns: ["account_id", "user_id"]
            isOneToOne: false
            referencedRelation: "account_records"
            referencedColumns: ["id", "user_id"]
          },
          {
            foreignKeyName: "account_rules_account_id_user_id_fkey"
            columns: ["account_id", "user_id"]
            isOneToOne: false
            referencedRelation: "trading_accounts"
            referencedColumns: ["id", "user_id"]
          },
        ]
      }
      analytics_events: {
        Row: {
          created_at: string
          event_name: string
          feature: string
          id: number
          metadata: Json
          user_id: string
        }
        Insert: {
          created_at?: string
          event_name: string
          feature: string
          id?: never
          metadata?: Json
          user_id: string
        }
        Update: {
          created_at?: string
          event_name?: string
          feature?: string
          id?: never
          metadata?: Json
          user_id?: string
        }
        Relationships: []
      }
      preferences: {
        Row: {
          guide: Json
          timezone: string
          countBy: string
          scope: string | null
          units: string
          selectedAccountId: string | null
          theme: string
          updated_at: string
          user_id: string
        }
        Insert: {
          timezone?: string
          countBy?: string
          scope?: string | null
          units?: string
          selectedAccountId?: string | null
          theme?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          guide?: Json
          timezone?: string
          countBy?: string
          scope?: string | null
          units?: string
          selectedAccountId?: string | null
          theme?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "preferences_selectedAccountId_user_id_fkey"
            columns: ["selectedAccountId", "user_id"]
            isOneToOne: false
            referencedRelation: "account_records"
            referencedColumns: ["id", "user_id"]
          },
          {
            foreignKeyName: "preferences_selectedAccountId_user_id_fkey"
            columns: ["selectedAccountId", "user_id"]
            isOneToOne: false
            referencedRelation: "trading_accounts"
            referencedColumns: ["id", "user_id"]
          },
        ]
      }
      profiles: {
        Row: {
          created_at: string
          id: string
          name: string
          terms_accepted_at: string | null
          terms_version: string | null
        }
        Insert: {
          created_at?: string
          id: string
          name?: string
          terms_accepted_at?: string | null
          terms_version?: string | null
        }
        Update: {
          created_at?: string
          id?: string
          name?: string
          terms_accepted_at?: string | null
          terms_version?: string | null
        }
        Relationships: []
      }
      review_moderation_audit: {
        Row: {
          action: string
          actor_user_id: string | null
          created_at: string
          id: number
          review_id: string
        }
        Insert: {
          action: string
          actor_user_id?: string | null
          created_at?: string
          id?: never
          review_id: string
        }
        Update: {
          action?: string
          actor_user_id?: string | null
          created_at?: string
          id?: never
          review_id?: string
        }
        Relationships: []
      }
      review_submissions: {
        Row: {
          approved_at: string | null
          approved_by: string | null
          id: string
          review_text: string
          reviewer_name: string
          status: string
          submitted_at: string
          user_id: string
        }
        Insert: {
          approved_at?: string | null
          approved_by?: string | null
          id?: string
          review_text: string
          reviewer_name: string
          status?: string
          submitted_at?: string
          user_id: string
        }
        Update: {
          approved_at?: string | null
          approved_by?: string | null
          id?: string
          review_text?: string
          reviewer_name?: string
          status?: string
          submitted_at?: string
          user_id?: string
        }
        Relationships: []
      }
      saved_instruments: {
        Row: {
          created_at: string
          id: string
          name: string
          updated_at: string
          user_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          name: string
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          name?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      scenarios: {
        Row: {
          createdAt: string
          id: string
          input: Json
          kind: string
          name: string
          user_id: string
        }
        Insert: {
          createdAt?: string
          id?: string
          input: Json
          kind: string
          name: string
          user_id: string
        }
        Update: {
          createdAt?: string
          id?: string
          input?: Json
          kind?: string
          name?: string
          user_id?: string
        }
        Relationships: []
      }
      strategies: {
        Row: {
          id: string
          name: string
          user_id: string
        }
        Insert: {
          id?: string
          name: string
          user_id: string
        }
        Update: {
          id?: string
          name?: string
          user_id?: string
        }
        Relationships: []
      }
      trade_shares: {
        Row: {
          created_at: string
          enabled: boolean
          id: string
          token_hash: string
          trade_id: string
          updated_at: string
          user_id: string
        }
        Insert: {
          created_at?: string
          enabled?: boolean
          id?: string
          token_hash: string
          trade_id: string
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          enabled?: boolean
          id?: string
          token_hash?: string
          trade_id?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "trade_shares_trade_owner_fkey"
            columns: ["trade_id", "user_id"]
            isOneToOne: false
            referencedRelation: "trade_records"
            referencedColumns: ["id", "user_id"]
          },
          {
            foreignKeyName: "trade_shares_trade_owner_fkey"
            columns: ["trade_id", "user_id"]
            isOneToOne: false
            referencedRelation: "trades"
            referencedColumns: ["id", "user_id"]
          },
        ]
      }
      trades: {
        Row: {
          entryPrice: number | null
          lots: number | null
          sessionId: string | null
          stopPrice: number | null
          targetPrice: number | null
          ideaId: string
          accountId: string
          additionalEvidencePaths: string[]
          additionalEvidenceUrls: string[]
          commission: number
          created_at: string
          date: string | null
          direction: string
          duration: number | null
          evidencePath: string
          evidenceUrl: string
          feelings: string
          grossPnl: number | null
          id: string
          mindset: string
          notes: string
          pnl: number | null
          rewardRisk: number | null
          riskPercent: number | null
          sequence: number
          session: string
          setupGrade: string
          sourceRow: number | null
          strategy: string
          symbol: string
          tags: string
          tradeTime: string | null
          updated_at: string
          user_id: string
          version: number
        }
        Insert: {
          ideaId?: string
          accountId: string
          additionalEvidencePaths?: string[]
          additionalEvidenceUrls?: string[]
          commission?: number
          created_at?: string
          date?: string | null
          direction?: string
          duration?: number | null
          evidencePath?: string
          evidenceUrl?: string
          feelings?: string
          grossPnl?: number | null
          id?: string
          mindset?: string
          notes?: string
          pnl?: number | null
          rewardRisk?: number | null
          riskPercent?: number | null
          sequence: number
          session?: string
          setupGrade?: string
          sourceRow?: number | null
          strategy?: string
          symbol?: string
          tags?: string
          tradeTime?: string | null
          updated_at?: string
          user_id: string
          version?: number
        }
        Update: {
          ideaId?: string
          accountId?: string
          additionalEvidencePaths?: string[]
          additionalEvidenceUrls?: string[]
          commission?: number
          created_at?: string
          date?: string | null
          direction?: string
          duration?: number | null
          evidencePath?: string
          evidenceUrl?: string
          feelings?: string
          grossPnl?: number | null
          id?: string
          mindset?: string
          notes?: string
          pnl?: number | null
          rewardRisk?: number | null
          riskPercent?: number | null
          sequence?: number
          session?: string
          setupGrade?: string
          sourceRow?: number | null
          strategy?: string
          symbol?: string
          tags?: string
          tradeTime?: string | null
          updated_at?: string
          user_id?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "trades_accountId_user_id_fkey"
            columns: ["accountId", "user_id"]
            isOneToOne: false
            referencedRelation: "account_records"
            referencedColumns: ["id", "user_id"]
          },
          {
            foreignKeyName: "trades_accountId_user_id_fkey"
            columns: ["accountId", "user_id"]
            isOneToOne: false
            referencedRelation: "trading_accounts"
            referencedColumns: ["id", "user_id"]
          },
        ]
      }
      trading_accounts: {
        Row: {
          color: string
          defaultRiskPercent: number | null
          accountType: string | null
          baselineBreakEven: boolean
          breakEvenBand: number
          createdAt: string
          currency: string
          currentPhase: number | null
          id: string
          initialBalance: number
          last_sequence: number
          name: string
          riskMetric: string
          sourceHash: string | null
          sourceSheet: string | null
          user_id: string
        }
        Insert: {
          color?: string
          defaultRiskPercent?: number | string | null
          accountType?: string | null
          baselineBreakEven?: boolean
          breakEvenBand?: number
          createdAt?: string
          currency?: string
          currentPhase?: number | null
          id?: string
          initialBalance: number
          last_sequence?: number
          name: string
          riskMetric?: string
          sourceHash?: string | null
          sourceSheet?: string | null
          user_id: string
        }
        Update: {
          color?: string
          defaultRiskPercent?: number | string | null
          accountType?: string | null
          baselineBreakEven?: boolean
          breakEvenBand?: number
          createdAt?: string
          currency?: string
          currentPhase?: number | null
          id?: string
          initialBalance?: number
          last_sequence?: number
          name?: string
          riskMetric?: string
          sourceHash?: string | null
          sourceSheet?: string | null
          user_id?: string
        }
        Relationships: []
      }
      user_roles: {
        Row: {
          created_at: string
          role: string
          user_id: string
        }
        Insert: {
          created_at?: string
          role: string
          user_id: string
        }
        Update: {
          created_at?: string
          role?: string
          user_id?: string
        }
        Relationships: []
      }
    }
    Views: {
      trading_session_records: {
        Row: { emotional: number | null; ended_at: string | null; focus: number | null; followed_plan: string | null; has_screenshot: boolean | null; id: string | null; intention: string | null; local_date: string | null; markets: string[] | null; notes: string | null; rest: number | null; rules: Json | null; scenarios: string | null; template: Json | null; pre_answers: Json | null; post_answers: Json | null; plan_answers: Json | null; lesson: string | null; execution_rating: number | null; post_completed_at: string | null; shared: boolean | null; started_at: string | null; to_improve: string | null; user_id: string | null; went_well: string | null }
        Relationships: []
      }
      session_account_records: {
        Row: { account_id: string | null; risk_pct: string | null; session_id: string | null; user_id: string | null }
        Relationships: []
      }
      instrument_spec_records: {
        Row: { lot_step: string | null; point_value: string | null; symbol: string | null; user_id: string | null }
        Relationships: []
      }
      account_stage_records: {
        Row: { account_id: string | null; daily_loss_pct: string | null; drawdown_type: string | null; ended_at: string | null; id: string | null; max_loss_pct: string | null; note: string | null; profit_split_pct: string | null; profit_target_pct: string | null; stage: string | null; stage_order: number | null; started_at: string | null; starting_balance: string | null; template_id: string | null; user_id: string | null; starts_at: string | null; ends_at: string | null; boundary_zone: string | null; started_after_trade_id: string | null; ended_by_trade_id: string | null; needs_zone_review: boolean | null }
        Relationships: []
      }
      withdrawal_records: {
        Row: { account_id: string | null; amount_received: string | null; balance_after: string | null; balance_before: string | null; date: string | null; gross_profit_withdrawn: string | null; id: string | null; note: string | null; resets_balance: boolean | null; stage_id: string | null; user_id: string | null; withdrawn_at: string | null }
        Relationships: []
      }
      account_records: {
        Row: {
          color: string | null
          defaultRiskPercent: string | null
          accountType: string | null
          baselineBreakEven: boolean | null
          breakEvenBand: string | null
          createdAt: string | null
          currency: string | null
          currentPhase: number | null
          id: string | null
          initialBalance: string | null
          last_sequence: number | null
          name: string | null
          riskMetric: string | null
          sourceHash: string | null
          sourceSheet: string | null
          user_id: string | null
        }
        Insert: {
          color?: string | null
          defaultRiskPercent?: never
          accountType?: string | null
          baselineBreakEven?: boolean | null
          breakEvenBand?: never
          createdAt?: string | null
          currency?: string | null
          currentPhase?: number | null
          id?: string | null
          initialBalance?: never
          last_sequence?: number | null
          name?: string | null
          riskMetric?: string | null
          sourceHash?: string | null
          sourceSheet?: string | null
          user_id?: string | null
        }
        Update: {
          color?: string | null
          defaultRiskPercent?: never
          accountType?: string | null
          baselineBreakEven?: boolean | null
          breakEvenBand?: never
          createdAt?: string | null
          currency?: string | null
          currentPhase?: number | null
          id?: string | null
          initialBalance?: never
          last_sequence?: number | null
          name?: string | null
          riskMetric?: string | null
          sourceHash?: string | null
          sourceSheet?: string | null
          user_id?: string | null
        }
        Relationships: []
      }
      account_rule_records: {
        Row: {
          account_id: string | null
          created_at: string | null
          dailyLossLimit: string | null
          drawdownType: string | null
          id: string | null
          maxLossLimit: string | null
          phase_number: number | null
          profitTarget: string | null
          rule_kind: string | null
          updated_at: string | null
          user_id: string | null
        }
        Insert: {
          account_id?: string | null
          created_at?: string | null
          dailyLossLimit?: never
          drawdownType?: string | null
          id?: string | null
          maxLossLimit?: never
          phase_number?: number | null
          profitTarget?: never
          rule_kind?: string | null
          updated_at?: string | null
          user_id?: string | null
        }
        Update: {
          account_id?: string | null
          created_at?: string | null
          dailyLossLimit?: never
          drawdownType?: string | null
          id?: string | null
          maxLossLimit?: never
          phase_number?: number | null
          profitTarget?: never
          rule_kind?: string | null
          updated_at?: string | null
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "account_rules_account_id_user_id_fkey"
            columns: ["account_id", "user_id"]
            isOneToOne: false
            referencedRelation: "account_records"
            referencedColumns: ["id", "user_id"]
          },
          {
            foreignKeyName: "account_rules_account_id_user_id_fkey"
            columns: ["account_id", "user_id"]
            isOneToOne: false
            referencedRelation: "trading_accounts"
            referencedColumns: ["id", "user_id"]
          },
        ]
      }
      trade_records: {
        Row: {
          exitPrice: string | null
          instrumentId: string | null
          openedAt: string | null
          closedAt: string | null
          phaseId: string | null
          phaseStatus: string | null
          phaseReview: string | null
          savedAt: string | null
          entryPrice: string | null
          lots: string | null
          sessionId: string | null
          stopPrice: string | null
          targetPrice: string | null
          ideaId: string | null
          accountId: string | null
          additionalEvidencePaths: string[] | null
          additionalEvidenceUrls: string[] | null
          commission: string | null
          date: string | null
          direction: string | null
          duration: number | null
          evidencePath: string | null
          evidenceUrl: string | null
          feelings: string | null
          grossPnl: string | null
          id: string | null
          mindset: string | null
          notes: string | null
          pnl: string | null
          rewardRisk: string | null
          riskPercent: string | null
          sequence: number | null
          session: string | null
          setupGrade: string | null
          sourceRow: number | null
          strategy: string | null
          symbol: string | null
          tags: string | null
          tradeTime: string | null
          user_id: string | null
          version: number | null
        }
        Insert: {
          ideaId?: string | null
          accountId?: string | null
          additionalEvidencePaths?: string[] | null
          additionalEvidenceUrls?: string[] | null
          commission?: never
          date?: string | null
          direction?: string | null
          duration?: number | null
          evidencePath?: string | null
          evidenceUrl?: string | null
          feelings?: string | null
          grossPnl?: never
          id?: string | null
          mindset?: string | null
          notes?: string | null
          pnl?: never
          rewardRisk?: never
          riskPercent?: never
          sequence?: number | null
          session?: string | null
          setupGrade?: string | null
          sourceRow?: number | null
          strategy?: string | null
          symbol?: string | null
          tags?: string | null
          tradeTime?: string | null
          user_id?: string | null
          version?: number | null
        }
        Update: {
          ideaId?: string | null
          accountId?: string | null
          additionalEvidencePaths?: string[] | null
          additionalEvidenceUrls?: string[] | null
          commission?: never
          date?: string | null
          direction?: string | null
          duration?: number | null
          evidencePath?: string | null
          evidenceUrl?: string | null
          feelings?: string | null
          grossPnl?: never
          id?: string | null
          mindset?: string | null
          notes?: string | null
          pnl?: never
          rewardRisk?: never
          riskPercent?: never
          sequence?: number | null
          session?: string | null
          setupGrade?: string | null
          sourceRow?: number | null
          strategy?: string | null
          symbol?: string | null
          tags?: string | null
          tradeTime?: string | null
          user_id?: string | null
          version?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "trades_accountId_user_id_fkey"
            columns: ["accountId", "user_id"]
            isOneToOne: false
            referencedRelation: "account_records"
            referencedColumns: ["id", "user_id"]
          },
          {
            foreignKeyName: "trades_accountId_user_id_fkey"
            columns: ["accountId", "user_id"]
            isOneToOne: false
            referencedRelation: "trading_accounts"
            referencedColumns: ["id", "user_id"]
          },
        ]
      }
    }
    Functions: {
      commit_import_batch: { Args: { p_job: string; p_limit?: number }; Returns: Json }
      undo_import_batch: { Args: { p_job: string; p_limit?: number }; Returns: Json }
      finish_report_export: { Args: { p_id: string; p_ok: boolean; p_pages: number; p_bytes: number }; Returns: undefined }
      unreferenced_evidence_paths: { Args: { p_paths: string[] }; Returns: string[] }
      update_trading_session: { Args: { p_id: string; p_data: Json }; Returns: string }
      pending_friend_requests: { Args: never; Returns: number }
      set_username: { Args: { p_username: string }; Returns: string }
      send_friend_request: { Args: { p_handle: string }; Returns: string }
      respond_friend: { Args: { p_id: string; p_action: string }; Returns: string }
      set_friend_permissions: { Args: { p_friend: string; p_data: Json }; Returns: undefined }
      friends_overview: { Args: never; Returns: Json }
      share_trade_idea: { Args: { p_idea: string }; Returns: string }
      share_weekly_recap: { Args: { p_week_start: string; p_note?: string }; Returns: string }
      delete_post: { Args: { p_post: string }; Returns: undefined }
      friend_feed: { Args: { p_kind?: string; p_before?: string; p_limit?: number }; Returns: Json }
      react_to_post: { Args: { p_post: string; p_action: string; p_body?: string }; Returns: undefined }
      delete_comment: { Args: { p_comment: string }; Returns: undefined }
      friend_profile: { Args: { p_friend: string; p_month?: string }; Returns: Json }
      create_own_risk_alert: { Args: { p_dedupe: string; p_payload: Json }; Returns: boolean }
      mark_notifications_read: { Args: { p_ids?: string[] }; Returns: number }
      close_trading_session: { Args: { p_data: Json; p_id: string }; Returns: string }
      set_session_screenshot: { Args: { p_id: string; p_path: string }; Returns: string }
      start_trading_session: { Args: { p_data: Json }; Returns: string }
      record_withdrawal: { Args: { p_account_id: string; p_data: Json }; Returns: string }
      start_account_stages: { Args: { p_account_id: string; p_data: Json }; Returns: string }
      transition_account_stage: { Args: { p_account_id: string; p_data: Json }; Returns: string }
      change_account_phase: { Args: { p_account_id: string; p_action: string; p_data: Json; p_confirm?: boolean; p_keep?: string[]; p_token?: string | null }; Returns: Json }
      move_trade_to_phase: { Args: { p_trade_id: string; p_stage_id: string }; Returns: Json }
      set_trade_excluded: { Args: { p_trade_id: string; p_excluded: boolean }; Returns: Json }
      move_trade_to_account: { Args: { p_trade_id: string; p_account_id: string }; Returns: Json }
      stop_tracking_stages: { Args: { p_account_id: string; p_type: string }; Returns: Json }
      confirm_phase_boundary: { Args: { p_stage_id: string }; Returns: string }
      phase_proposals: { Args: { p_account_id: string }; Returns: { trade_id: string; stage_id: string | null; certain: boolean }[] }
      undo_last_stage: { Args: { p_account_id: string }; Returns: string }
      update_active_stage: { Args: { p_account_id: string; p_data: Json }; Returns: string }
      link_trade_executions: { Args: { p_trade_ids: string[] }; Returns: string }
      save_account_group: {
        Args: { p_account_ids: string[]; p_id?: string; p_name: string }
        Returns: string
      }
      save_trade_idea: { Args: { p_executions: Json; p_shared: Json }; Returns: Json }
      unlink_trade_execution: { Args: { p_trade_id: string }; Returns: string }
      get_admin_dashboard: {
        Args: {
          p_range?: string
          p_review_page?: number
          p_review_status?: string
          p_user_page?: number
        }
        Returns: Json
      }
      get_admin_news_analytics: { Args: { p_range?: string }; Returns: Json }
      import_workbook: { Args: { p_sheets: Json }; Returns: Json }
      record_analytics_event: {
        Args: { p_event_name: string; p_feature: string; p_metadata?: Json }
        Returns: undefined
      }
      save_trade: { Args: { p_data: Json; p_id?: string }; Returns: Json }
      save_trading_account: {
        Args: { p_data: Json; p_id?: string }
        Returns: string
      }
      set_trade_evidence_path: {
        Args: { p_path: string; p_slot: number; p_trade_id: string }
        Returns: string
      }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {},
  },
} as const
