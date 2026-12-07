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
    PostgrestVersion: "14.5"
  }
  public: {
    Tables: {
      ai_logs: {
        Row: {
          context_unavailable_count: number
          created_at: string
          error_message: string | null
          error_type: string | null
          has_enough_signal: boolean | null
          id: string
          input_tokens: number | null
          iterations: number | null
          latency_ms: number | null
          memory_adds: number | null
          memory_count: number
          memory_deletes: number | null
          memory_replaces: number | null
          message_id: string | null
          model: string | null
          output_tokens: number | null
          prompt_version: string | null
          route: string
          route_type: string
          success: boolean
          thread_id: string | null
          tool_calls: number | null
          tool_failures: number | null
          tool_writes: number | null
          total_tokens: number | null
          user_id: string
          web_search_requests: number | null
        }
        Insert: {
          context_unavailable_count?: number
          created_at?: string
          error_message?: string | null
          error_type?: string | null
          has_enough_signal?: boolean | null
          id?: string
          input_tokens?: number | null
          iterations?: number | null
          latency_ms?: number | null
          memory_adds?: number | null
          memory_count?: number
          memory_deletes?: number | null
          memory_replaces?: number | null
          message_id?: string | null
          model?: string | null
          output_tokens?: number | null
          prompt_version?: string | null
          route?: string
          route_type: string
          success?: boolean
          thread_id?: string | null
          tool_calls?: number | null
          tool_failures?: number | null
          tool_writes?: number | null
          total_tokens?: number | null
          user_id: string
          web_search_requests?: number | null
        }
        Update: {
          context_unavailable_count?: number
          created_at?: string
          error_message?: string | null
          error_type?: string | null
          has_enough_signal?: boolean | null
          id?: string
          input_tokens?: number | null
          iterations?: number | null
          latency_ms?: number | null
          memory_adds?: number | null
          memory_count?: number
          memory_deletes?: number | null
          memory_replaces?: number | null
          message_id?: string | null
          model?: string | null
          output_tokens?: number | null
          prompt_version?: string | null
          route?: string
          route_type?: string
          success?: boolean
          thread_id?: string | null
          tool_calls?: number | null
          tool_failures?: number | null
          tool_writes?: number | null
          total_tokens?: number | null
          user_id?: string
          web_search_requests?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "ai_logs_message_id_fkey"
            columns: ["message_id"]
            isOneToOne: false
            referencedRelation: "ai_messages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_logs_thread_id_fkey"
            columns: ["thread_id"]
            isOneToOne: false
            referencedRelation: "ai_threads"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_logs_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      ai_messages: {
        Row: {
          content: string
          created_at: string
          id: string
          metadata: Json
          model: string | null
          role: string
          thread_id: string
          token_count: number | null
          user_id: string
        }
        Insert: {
          content: string
          created_at?: string
          id?: string
          metadata?: Json
          model?: string | null
          role: string
          thread_id: string
          token_count?: number | null
          user_id: string
        }
        Update: {
          content?: string
          created_at?: string
          id?: string
          metadata?: Json
          model?: string | null
          role?: string
          thread_id?: string
          token_count?: number | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "ai_messages_thread_id_user_id_fkey"
            columns: ["thread_id", "user_id"]
            isOneToOne: false
            referencedRelation: "ai_threads"
            referencedColumns: ["id", "user_id"]
          },
          {
            foreignKeyName: "ai_messages_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      ai_threads: {
        Row: {
          context_summary: string | null
          created_at: string
          id: string
          thread_date: string | null
          title: string | null
          updated_at: string
          user_id: string
        }
        Insert: {
          context_summary?: string | null
          created_at?: string
          id?: string
          thread_date?: string | null
          title?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          context_summary?: string | null
          created_at?: string
          id?: string
          thread_date?: string | null
          title?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "ai_threads_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      ai_tool_calls: {
        Row: {
          applied_at: string | null
          args: Json | null
          assistant_message_id: string | null
          created_at: string
          decided_at: string | null
          error_code: string | null
          expires_at: string | null
          fingerprint: string
          id: string
          preview: Json
          provider_tool_use_id: string | null
          result: Json | null
          risk: string
          status: string
          thread_id: string
          tool_name: string
          tool_version: number
          undo: Json | null
          undo_expires_at: string | null
          undo_started_at: string | null
          undone_at: string | null
          user_id: string
          user_message_id: string
        }
        Insert: {
          applied_at?: string | null
          args?: Json | null
          assistant_message_id?: string | null
          created_at?: string
          decided_at?: string | null
          error_code?: string | null
          expires_at?: string | null
          fingerprint: string
          id?: string
          preview?: Json
          provider_tool_use_id?: string | null
          result?: Json | null
          risk: string
          status: string
          thread_id: string
          tool_name: string
          tool_version?: number
          undo?: Json | null
          undo_expires_at?: string | null
          undo_started_at?: string | null
          undone_at?: string | null
          user_id: string
          user_message_id: string
        }
        Update: {
          applied_at?: string | null
          args?: Json | null
          assistant_message_id?: string | null
          created_at?: string
          decided_at?: string | null
          error_code?: string | null
          expires_at?: string | null
          fingerprint?: string
          id?: string
          preview?: Json
          provider_tool_use_id?: string | null
          result?: Json | null
          risk?: string
          status?: string
          thread_id?: string
          tool_name?: string
          tool_version?: number
          undo?: Json | null
          undo_expires_at?: string | null
          undo_started_at?: string | null
          undone_at?: string | null
          user_id?: string
          user_message_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "ai_tool_calls_assistant_message_id_fkey"
            columns: ["assistant_message_id"]
            isOneToOne: false
            referencedRelation: "ai_messages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_tool_calls_thread_id_user_id_fkey"
            columns: ["thread_id", "user_id"]
            isOneToOne: false
            referencedRelation: "ai_threads"
            referencedColumns: ["id", "user_id"]
          },
          {
            foreignKeyName: "ai_tool_calls_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_tool_calls_user_message_id_fkey"
            columns: ["user_message_id"]
            isOneToOne: false
            referencedRelation: "ai_messages"
            referencedColumns: ["id"]
          },
        ]
      }
      ai_usage_daily: {
        Row: {
          created_at: string
          memory_revision_count: number
          request_count: number
          updated_at: string
          usage_date: string
          user_id: string
          web_search_count: number
        }
        Insert: {
          created_at?: string
          memory_revision_count?: number
          request_count?: number
          updated_at?: string
          usage_date: string
          user_id: string
          web_search_count?: number
        }
        Update: {
          created_at?: string
          memory_revision_count?: number
          request_count?: number
          updated_at?: string
          usage_date?: string
          user_id?: string
          web_search_count?: number
        }
        Relationships: [
          {
            foreignKeyName: "ai_usage_daily_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      daily_checkins: {
        Row: {
          checkin_date: string
          checkin_type: string
          created_at: string
          energy_score: number | null
          focus_score: number | null
          free_text: string | null
          id: string
          mood: string | null
          stress_score: number | null
          user_id: string
        }
        Insert: {
          checkin_date: string
          checkin_type?: string
          created_at?: string
          energy_score?: number | null
          focus_score?: number | null
          free_text?: string | null
          id?: string
          mood?: string | null
          stress_score?: number | null
          user_id: string
        }
        Update: {
          checkin_date?: string
          checkin_type?: string
          created_at?: string
          energy_score?: number | null
          focus_score?: number | null
          free_text?: string | null
          id?: string
          mood?: string | null
          stress_score?: number | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "daily_checkins_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      daily_plan_blocks: {
        Row: {
          block_type: string
          created_at: string
          daily_plan_id: string
          description: string | null
          end_time: string | null
          id: string
          related_task_id: string | null
          sort_order: number
          start_time: string | null
          title: string
          user_id: string
        }
        Insert: {
          block_type?: string
          created_at?: string
          daily_plan_id: string
          description?: string | null
          end_time?: string | null
          id?: string
          related_task_id?: string | null
          sort_order?: number
          start_time?: string | null
          title: string
          user_id: string
        }
        Update: {
          block_type?: string
          created_at?: string
          daily_plan_id?: string
          description?: string | null
          end_time?: string | null
          id?: string
          related_task_id?: string | null
          sort_order?: number
          start_time?: string | null
          title?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "daily_plan_blocks_daily_plan_id_user_id_fkey"
            columns: ["daily_plan_id", "user_id"]
            isOneToOne: false
            referencedRelation: "daily_plans"
            referencedColumns: ["id", "user_id"]
          },
          {
            foreignKeyName: "daily_plan_blocks_related_task_id_user_id_fkey"
            columns: ["related_task_id", "user_id"]
            isOneToOne: false
            referencedRelation: "tasks"
            referencedColumns: ["id", "user_id"]
          },
          {
            foreignKeyName: "daily_plan_blocks_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      daily_plans: {
        Row: {
          ai_generated: boolean
          created_at: string
          id: string
          load_score: number | null
          plan_date: string
          status: string
          summary: string | null
          updated_at: string
          user_id: string
        }
        Insert: {
          ai_generated?: boolean
          created_at?: string
          id?: string
          load_score?: number | null
          plan_date: string
          status?: string
          summary?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          ai_generated?: boolean
          created_at?: string
          id?: string
          load_score?: number | null
          plan_date?: string
          status?: string
          summary?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "daily_plans_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      foods: {
        Row: {
          aliases: string[]
          barcode: string | null
          carbs_g: number
          created_at: string
          fat_g: number
          id: string
          kcal: number
          name: string
          protein_g: number
          recipe_servings: number | null
          recipe_total_grams: number | null
          recipe_unit: string | null
          serving_description: string | null
          serving_grams: number | null
          source: string
          updated_at: string
          user_id: string
        }
        Insert: {
          aliases?: string[]
          barcode?: string | null
          carbs_g?: number
          created_at?: string
          fat_g?: number
          id?: string
          kcal: number
          name: string
          protein_g?: number
          recipe_servings?: number | null
          recipe_total_grams?: number | null
          recipe_unit?: string | null
          serving_description?: string | null
          serving_grams?: number | null
          source: string
          updated_at?: string
          user_id: string
        }
        Update: {
          aliases?: string[]
          barcode?: string | null
          carbs_g?: number
          created_at?: string
          fat_g?: number
          id?: string
          kcal?: number
          name?: string
          protein_g?: number
          recipe_servings?: number | null
          recipe_total_grams?: number | null
          recipe_unit?: string | null
          serving_description?: string | null
          serving_grams?: number | null
          source?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "foods_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      goals: {
        Row: {
          category: string | null
          created_at: string
          description: string | null
          id: string
          progress_value: number
          status: string
          target_date: string | null
          target_value: number | null
          title: string
          unit: string | null
          updated_at: string
          user_id: string
        }
        Insert: {
          category?: string | null
          created_at?: string
          description?: string | null
          id?: string
          progress_value?: number
          status?: string
          target_date?: string | null
          target_value?: number | null
          title: string
          unit?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          category?: string | null
          created_at?: string
          description?: string | null
          id?: string
          progress_value?: number
          status?: string
          target_date?: string | null
          target_value?: number | null
          title?: string
          unit?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "goals_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      habit_logs: {
        Row: {
          created_at: string
          habit_id: string
          id: string
          log_date: string
          note: string | null
          status: string
          user_id: string
          value: number
        }
        Insert: {
          created_at?: string
          habit_id: string
          id?: string
          log_date: string
          note?: string | null
          status?: string
          user_id: string
          value?: number
        }
        Update: {
          created_at?: string
          habit_id?: string
          id?: string
          log_date?: string
          note?: string | null
          status?: string
          user_id?: string
          value?: number
        }
        Relationships: [
          {
            foreignKeyName: "habit_logs_habit_id_user_id_fkey"
            columns: ["habit_id", "user_id"]
            isOneToOne: false
            referencedRelation: "habits"
            referencedColumns: ["id", "user_id"]
          },
          {
            foreignKeyName: "habit_logs_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      habits: {
        Row: {
          created_at: string
          days_of_week: number[]
          description: string | null
          frequency_type: string
          id: string
          is_active: boolean
          target_count: number
          target_unit: string
          title: string
          updated_at: string
          user_id: string
          xp_reward: number
        }
        Insert: {
          created_at?: string
          days_of_week?: number[]
          description?: string | null
          frequency_type?: string
          id?: string
          is_active?: boolean
          target_count?: number
          target_unit?: string
          title: string
          updated_at?: string
          user_id: string
          xp_reward?: number
        }
        Update: {
          created_at?: string
          days_of_week?: number[]
          description?: string | null
          frequency_type?: string
          id?: string
          is_active?: boolean
          target_count?: number
          target_unit?: string
          title?: string
          updated_at?: string
          user_id?: string
          xp_reward?: number
        }
        Relationships: [
          {
            foreignKeyName: "habits_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      meal_entries: {
        Row: {
          carbs_g: number
          created_at: string
          eaten_on: string
          fat_g: number
          fat_level: string | null
          food_id: string | null
          grams: number | null
          id: string
          kcal: number
          meal: string
          name: string
          protein_g: number
          quantity: number | null
          raw_input: string | null
          source: string
          unit: string | null
          updated_at: string
          user_id: string
        }
        Insert: {
          carbs_g?: number
          created_at?: string
          eaten_on: string
          fat_g?: number
          fat_level?: string | null
          food_id?: string | null
          grams?: number | null
          id?: string
          kcal: number
          meal: string
          name: string
          protein_g?: number
          quantity?: number | null
          raw_input?: string | null
          source: string
          unit?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          carbs_g?: number
          created_at?: string
          eaten_on?: string
          fat_g?: number
          fat_level?: string | null
          food_id?: string | null
          grams?: number | null
          id?: string
          kcal?: number
          meal?: string
          name?: string
          protein_g?: number
          quantity?: number | null
          raw_input?: string | null
          source?: string
          unit?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "meal_entries_food_id_user_id_fkey"
            columns: ["food_id", "user_id"]
            isOneToOne: false
            referencedRelation: "foods"
            referencedColumns: ["id", "user_id"]
          },
          {
            foreignKeyName: "meal_entries_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      notification_preferences: {
        Row: {
          created_at: string
          daily_summary: boolean
          daily_summary_time: string
          day_close: boolean
          meal_breakfast_time: string | null
          meal_dinner_time: string | null
          meal_lunch_time: string | null
          meal_reminder: boolean
          quiet_end: string
          quiet_hours: boolean
          quiet_start: string
          streak_warning: boolean
          streak_warning_time: string
          task_lead_minutes: number
          task_reminders: boolean
          task_repeat: boolean
          task_repeat_minutes: number
          timezone: string
          updated_at: string
          user_id: string
          water_reminder: boolean
          water_reminder_times: string[]
          weekly_review: boolean
          weekly_review_time: string
        }
        Insert: {
          created_at?: string
          daily_summary?: boolean
          daily_summary_time?: string
          day_close?: boolean
          meal_breakfast_time?: string | null
          meal_dinner_time?: string | null
          meal_lunch_time?: string | null
          meal_reminder?: boolean
          quiet_end?: string
          quiet_hours?: boolean
          quiet_start?: string
          streak_warning?: boolean
          streak_warning_time?: string
          task_lead_minutes?: number
          task_reminders?: boolean
          task_repeat?: boolean
          task_repeat_minutes?: number
          timezone?: string
          updated_at?: string
          user_id: string
          water_reminder?: boolean
          water_reminder_times?: string[]
          weekly_review?: boolean
          weekly_review_time?: string
        }
        Update: {
          created_at?: string
          daily_summary?: boolean
          daily_summary_time?: string
          day_close?: boolean
          meal_breakfast_time?: string | null
          meal_dinner_time?: string | null
          meal_lunch_time?: string | null
          meal_reminder?: boolean
          quiet_end?: string
          quiet_hours?: boolean
          quiet_start?: string
          streak_warning?: boolean
          streak_warning_time?: string
          task_lead_minutes?: number
          task_reminders?: boolean
          task_repeat?: boolean
          task_repeat_minutes?: number
          timezone?: string
          updated_at?: string
          user_id?: string
          water_reminder?: boolean
          water_reminder_times?: string[]
          weekly_review?: boolean
          weekly_review_time?: string
        }
        Relationships: [
          {
            foreignKeyName: "notification_preferences_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      nutrition_profiles: {
        Row: {
          activity_level: string
          birth_date: string
          carbs_g_target: number
          created_at: string
          fat_g_target: number
          goal: string
          height_cm: number
          kcal_target: number
          protein_g_target: number
          sex: string
          targets_overridden: boolean
          updated_at: string
          user_id: string
          water_ml_target: number
        }
        Insert: {
          activity_level: string
          birth_date: string
          carbs_g_target: number
          created_at?: string
          fat_g_target: number
          goal: string
          height_cm: number
          kcal_target: number
          protein_g_target: number
          sex: string
          targets_overridden?: boolean
          updated_at?: string
          user_id: string
          water_ml_target?: number
        }
        Update: {
          activity_level?: string
          birth_date?: string
          carbs_g_target?: number
          created_at?: string
          fat_g_target?: number
          goal?: string
          height_cm?: number
          kcal_target?: number
          protein_g_target?: number
          sex?: string
          targets_overridden?: boolean
          updated_at?: string
          user_id?: string
          water_ml_target?: number
        }
        Relationships: [
          {
            foreignKeyName: "nutrition_profiles_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      onboarding_responses: {
        Row: {
          answers: Json
          completed_at: string
          draft_created_at: string | null
          draft_expires_at: string | null
          draft_id: string
          id: string
          preview: Json
          schema_version: number
          source_platform: string
          user_id: string
        }
        Insert: {
          answers: Json
          completed_at?: string
          draft_created_at?: string | null
          draft_expires_at?: string | null
          draft_id: string
          id?: string
          preview: Json
          schema_version: number
          source_platform: string
          user_id: string
        }
        Update: {
          answers?: Json
          completed_at?: string
          draft_created_at?: string | null
          draft_expires_at?: string | null
          draft_id?: string
          id?: string
          preview?: Json
          schema_version?: number
          source_platform?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "onboarding_responses_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      product_events: {
        Row: {
          created_at: string
          event_type: string
          id: string
          metadata: Json
          source_platform: string
          user_id: string
        }
        Insert: {
          created_at?: string
          event_type: string
          id?: string
          metadata?: Json
          source_platform: string
          user_id: string
        }
        Update: {
          created_at?: string
          event_type?: string
          id?: string
          metadata?: Json
          source_platform?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "product_events_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          ai_daily_limit: number
          avatar_url: string | null
          created_at: string
          current_rank_id: string | null
          display_name: string | null
          id: string
          locale: string
          onboarding_completed: boolean
          role: string
          timezone: string
          total_xp: number
          updated_at: string
        }
        Insert: {
          ai_daily_limit?: number
          avatar_url?: string | null
          created_at?: string
          current_rank_id?: string | null
          display_name?: string | null
          id: string
          locale?: string
          onboarding_completed?: boolean
          role?: string
          timezone?: string
          total_xp?: number
          updated_at?: string
        }
        Update: {
          ai_daily_limit?: number
          avatar_url?: string | null
          created_at?: string
          current_rank_id?: string | null
          display_name?: string | null
          id?: string
          locale?: string
          onboarding_completed?: boolean
          role?: string
          timezone?: string
          total_xp?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "profiles_current_rank_id_fkey"
            columns: ["current_rank_id"]
            isOneToOne: false
            referencedRelation: "ranks"
            referencedColumns: ["id"]
          },
        ]
      }
      push_subscriptions: {
        Row: {
          auth: string
          created_at: string
          endpoint: string
          failure_count: number
          id: string
          last_success_at: string | null
          p256dh: string
          updated_at: string
          user_id: string
        }
        Insert: {
          auth: string
          created_at?: string
          endpoint: string
          failure_count?: number
          id?: string
          last_success_at?: string | null
          p256dh: string
          updated_at?: string
          user_id: string
        }
        Update: {
          auth?: string
          created_at?: string
          endpoint?: string
          failure_count?: number
          id?: string
          last_success_at?: string | null
          p256dh?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "push_subscriptions_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      ranks: {
        Row: {
          created_at: string
          description: string | null
          icon_url: string | null
          id: string
          level: number
          min_xp: number
          name: string
        }
        Insert: {
          created_at?: string
          description?: string | null
          icon_url?: string | null
          id?: string
          level: number
          min_xp: number
          name: string
        }
        Update: {
          created_at?: string
          description?: string | null
          icon_url?: string | null
          id?: string
          level?: number
          min_xp?: number
          name?: string
        }
        Relationships: []
      }
      recipe_ingredients: {
        Row: {
          carbs_g: number
          created_at: string
          estimated: boolean
          fat_g: number
          food_id: string | null
          grams: number | null
          id: string
          kcal: number
          name: string
          position: number
          protein_g: number
          quantity: number | null
          recipe_id: string
          unit: string | null
          user_id: string
        }
        Insert: {
          carbs_g?: number
          created_at?: string
          estimated?: boolean
          fat_g?: number
          food_id?: string | null
          grams?: number | null
          id?: string
          kcal: number
          name: string
          position: number
          protein_g?: number
          quantity?: number | null
          recipe_id: string
          unit?: string | null
          user_id: string
        }
        Update: {
          carbs_g?: number
          created_at?: string
          estimated?: boolean
          fat_g?: number
          food_id?: string | null
          grams?: number | null
          id?: string
          kcal?: number
          name?: string
          position?: number
          protein_g?: number
          quantity?: number | null
          recipe_id?: string
          unit?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "recipe_ingredients_food_id_user_id_fkey"
            columns: ["food_id", "user_id"]
            isOneToOne: false
            referencedRelation: "foods"
            referencedColumns: ["id", "user_id"]
          },
          {
            foreignKeyName: "recipe_ingredients_recipe_id_user_id_fkey"
            columns: ["recipe_id", "user_id"]
            isOneToOne: false
            referencedRelation: "foods"
            referencedColumns: ["id", "user_id"]
          },
        ]
      }
      saved_meal_items: {
        Row: {
          carbs_g: number
          created_at: string
          fat_g: number
          food_id: string | null
          grams: number | null
          id: string
          kcal: number
          name: string
          position: number
          protein_g: number
          quantity: number | null
          saved_meal_id: string
          unit: string | null
          user_id: string
        }
        Insert: {
          carbs_g?: number
          created_at?: string
          fat_g?: number
          food_id?: string | null
          grams?: number | null
          id?: string
          kcal: number
          name: string
          position: number
          protein_g?: number
          quantity?: number | null
          saved_meal_id: string
          unit?: string | null
          user_id: string
        }
        Update: {
          carbs_g?: number
          created_at?: string
          fat_g?: number
          food_id?: string | null
          grams?: number | null
          id?: string
          kcal?: number
          name?: string
          position?: number
          protein_g?: number
          quantity?: number | null
          saved_meal_id?: string
          unit?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "saved_meal_items_food_id_user_id_fkey"
            columns: ["food_id", "user_id"]
            isOneToOne: false
            referencedRelation: "foods"
            referencedColumns: ["id", "user_id"]
          },
          {
            foreignKeyName: "saved_meal_items_saved_meal_id_user_id_fkey"
            columns: ["saved_meal_id", "user_id"]
            isOneToOne: false
            referencedRelation: "saved_meals"
            referencedColumns: ["id", "user_id"]
          },
        ]
      }
      saved_meals: {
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
        Relationships: [
          {
            foreignKeyName: "saved_meals_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      streaks: {
        Row: {
          best_count: number
          created_at: string
          current_count: number
          habit_id: string | null
          id: string
          last_active_date: string | null
          streak_type: string
          updated_at: string
          user_id: string
        }
        Insert: {
          best_count?: number
          created_at?: string
          current_count?: number
          habit_id?: string | null
          id?: string
          last_active_date?: string | null
          streak_type: string
          updated_at?: string
          user_id: string
        }
        Update: {
          best_count?: number
          created_at?: string
          current_count?: number
          habit_id?: string | null
          id?: string
          last_active_date?: string | null
          streak_type?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "streaks_habit_id_user_id_fkey"
            columns: ["habit_id", "user_id"]
            isOneToOne: false
            referencedRelation: "habits"
            referencedColumns: ["id", "user_id"]
          },
          {
            foreignKeyName: "streaks_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      task_label_links: {
        Row: {
          created_at: string
          label_id: string
          task_id: string
          user_id: string
        }
        Insert: {
          created_at?: string
          label_id: string
          task_id: string
          user_id: string
        }
        Update: {
          created_at?: string
          label_id?: string
          task_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "task_label_links_label_id_user_id_fkey"
            columns: ["label_id", "user_id"]
            isOneToOne: false
            referencedRelation: "task_labels"
            referencedColumns: ["id", "user_id"]
          },
          {
            foreignKeyName: "task_label_links_task_id_user_id_fkey"
            columns: ["task_id", "user_id"]
            isOneToOne: false
            referencedRelation: "tasks"
            referencedColumns: ["id", "user_id"]
          },
          {
            foreignKeyName: "task_label_links_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      task_labels: {
        Row: {
          color: string | null
          created_at: string
          id: string
          name: string
          updated_at: string
          user_id: string
        }
        Insert: {
          color?: string | null
          created_at?: string
          id?: string
          name: string
          updated_at?: string
          user_id: string
        }
        Update: {
          color?: string | null
          created_at?: string
          id?: string
          name?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "task_labels_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      task_recurrences: {
        Row: {
          category: string
          color: string
          created_at: string
          description: string | null
          end_time: string | null
          ends_on: string | null
          id: string
          kind: string
          month_day: number | null
          priority: string
          reminder_lead_minutes: number | null
          start_time: string | null
          starts_on: string
          stopped_at: string | null
          timezone: string
          title: string
          updated_at: string
          user_id: string
          weekdays: number[] | null
        }
        Insert: {
          category: string
          color: string
          created_at?: string
          description?: string | null
          end_time?: string | null
          ends_on?: string | null
          id?: string
          kind: string
          month_day?: number | null
          priority: string
          reminder_lead_minutes?: number | null
          start_time?: string | null
          starts_on: string
          stopped_at?: string | null
          timezone?: string
          title: string
          updated_at?: string
          user_id: string
          weekdays?: number[] | null
        }
        Update: {
          category?: string
          color?: string
          created_at?: string
          description?: string | null
          end_time?: string | null
          ends_on?: string | null
          id?: string
          kind?: string
          month_day?: number | null
          priority?: string
          reminder_lead_minutes?: number | null
          start_time?: string | null
          starts_on?: string
          stopped_at?: string | null
          timezone?: string
          title?: string
          updated_at?: string
          user_id?: string
          weekdays?: number[] | null
        }
        Relationships: [
          {
            foreignKeyName: "task_recurrences_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      tasks: {
        Row: {
          completed_at: string | null
          created_at: string
          description: string | null
          due_date: string | null
          end_time: string | null
          energy_level: string | null
          focus_level: string | null
          goal_id: string | null
          id: string
          occurrence_date: string | null
          priority: string
          recurrence_id: string | null
          reminder_lead_minutes: number | null
          sort_order: number
          source: string
          start_time: string | null
          status: string
          title: string
          updated_at: string
          user_id: string
          xp_reward: number
        }
        Insert: {
          completed_at?: string | null
          created_at?: string
          description?: string | null
          due_date?: string | null
          end_time?: string | null
          energy_level?: string | null
          focus_level?: string | null
          goal_id?: string | null
          id?: string
          occurrence_date?: string | null
          priority?: string
          recurrence_id?: string | null
          reminder_lead_minutes?: number | null
          sort_order?: number
          source?: string
          start_time?: string | null
          status?: string
          title: string
          updated_at?: string
          user_id: string
          xp_reward?: number
        }
        Update: {
          completed_at?: string | null
          created_at?: string
          description?: string | null
          due_date?: string | null
          end_time?: string | null
          energy_level?: string | null
          focus_level?: string | null
          goal_id?: string | null
          id?: string
          occurrence_date?: string | null
          priority?: string
          recurrence_id?: string | null
          reminder_lead_minutes?: number | null
          sort_order?: number
          source?: string
          start_time?: string | null
          status?: string
          title?: string
          updated_at?: string
          user_id?: string
          xp_reward?: number
        }
        Relationships: [
          {
            foreignKeyName: "tasks_goal_id_user_id_fkey"
            columns: ["goal_id", "user_id"]
            isOneToOne: false
            referencedRelation: "goals"
            referencedColumns: ["id", "user_id"]
          },
          {
            foreignKeyName: "tasks_recurrence_id_user_id_fkey"
            columns: ["recurrence_id", "user_id"]
            isOneToOne: false
            referencedRelation: "task_recurrences"
            referencedColumns: ["id", "user_id"]
          },
          {
            foreignKeyName: "tasks_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      user_memories: {
        Row: {
          content: string
          created_at: string
          deleted_at: string | null
          id: string
          importance: number
          source: string
          type: string
          updated_at: string
          user_id: string
        }
        Insert: {
          content: string
          created_at?: string
          deleted_at?: string | null
          id?: string
          importance?: number
          source?: string
          type: string
          updated_at?: string
          user_id: string
        }
        Update: {
          content?: string
          created_at?: string
          deleted_at?: string | null
          id?: string
          importance?: number
          source?: string
          type?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "user_memories_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      user_memory_documents: {
        Row: {
          content: string
          created_at: string
          enabled: boolean
          legacy_migrated_at: string | null
          updated_at: string
          user_id: string
          version: number
        }
        Insert: {
          content?: string
          created_at?: string
          enabled?: boolean
          legacy_migrated_at?: string | null
          updated_at?: string
          user_id: string
          version?: number
        }
        Update: {
          content?: string
          created_at?: string
          enabled?: boolean
          legacy_migrated_at?: string | null
          updated_at?: string
          user_id?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "user_memory_documents_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      user_memory_revisions: {
        Row: {
          content: string
          created_at: string
          id: string
          ops: Json
          source: string
          user_id: string
          user_message_id: string | null
          version: number
        }
        Insert: {
          content: string
          created_at?: string
          id?: string
          ops?: Json
          source: string
          user_id: string
          user_message_id?: string | null
          version: number
        }
        Update: {
          content?: string
          created_at?: string
          id?: string
          ops?: Json
          source?: string
          user_id?: string
          user_message_id?: string | null
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "user_memory_revisions_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "user_memory_revisions_user_message_id_fkey"
            columns: ["user_message_id"]
            isOneToOne: false
            referencedRelation: "ai_messages"
            referencedColumns: ["id"]
          },
        ]
      }
      user_preferences: {
        Row: {
          ai_tone: string
          created_at: string
          main_struggle: string
          motivation_driver: string
          onboarding_completed_at: string
          onboarding_schema_version: number
          planning_style: string
          proactivity_level: string
          source_platform: string
          support_style: string
          updated_at: string
          user_id: string
        }
        Insert: {
          ai_tone: string
          created_at?: string
          main_struggle: string
          motivation_driver: string
          onboarding_completed_at?: string
          onboarding_schema_version: number
          planning_style: string
          proactivity_level: string
          source_platform: string
          support_style: string
          updated_at?: string
          user_id: string
        }
        Update: {
          ai_tone?: string
          created_at?: string
          main_struggle?: string
          motivation_driver?: string
          onboarding_completed_at?: string
          onboarding_schema_version?: number
          planning_style?: string
          proactivity_level?: string
          source_platform?: string
          support_style?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "user_preferences_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      user_settings: {
        Row: {
          ai_tone: string
          created_at: string
          daily_reminder_time: string | null
          id: string
          notification_enabled: boolean
          privacy_mode: boolean
          theme: string
          updated_at: string
          user_id: string
          week_starts_on: number
        }
        Insert: {
          ai_tone?: string
          created_at?: string
          daily_reminder_time?: string | null
          id?: string
          notification_enabled?: boolean
          privacy_mode?: boolean
          theme?: string
          updated_at?: string
          user_id: string
          week_starts_on?: number
        }
        Update: {
          ai_tone?: string
          created_at?: string
          daily_reminder_time?: string | null
          id?: string
          notification_enabled?: boolean
          privacy_mode?: boolean
          theme?: string
          updated_at?: string
          user_id?: string
          week_starts_on?: number
        }
        Relationships: [
          {
            foreignKeyName: "user_settings_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      water_logs: {
        Row: {
          amount_ml: number
          created_at: string
          id: string
          logged_on: string
          user_id: string
        }
        Insert: {
          amount_ml: number
          created_at?: string
          id?: string
          logged_on: string
          user_id: string
        }
        Update: {
          amount_ml?: number
          created_at?: string
          id?: string
          logged_on?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "water_logs_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      weather_locations: {
        Row: {
          country_code: string | null
          created_at: string
          latitude: number
          longitude: number
          name: string
          place_id: number
          region: string | null
          updated_at: string
          user_id: string
        }
        Insert: {
          country_code?: string | null
          created_at?: string
          latitude: number
          longitude: number
          name: string
          place_id: number
          region?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          country_code?: string | null
          created_at?: string
          latitude?: number
          longitude?: number
          name?: string
          place_id?: number
          region?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "weather_locations_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      weekly_reviews: {
        Row: {
          created_at: string
          generated_at: string | null
          generation_count: number
          input_hash: string | null
          model: string | null
          observations: Json | null
          prompt_version: string | null
          suggestion: string | null
          updated_at: string
          user_id: string
          week_start: string
        }
        Insert: {
          created_at?: string
          generated_at?: string | null
          generation_count?: number
          input_hash?: string | null
          model?: string | null
          observations?: Json | null
          prompt_version?: string | null
          suggestion?: string | null
          updated_at?: string
          user_id: string
          week_start: string
        }
        Update: {
          created_at?: string
          generated_at?: string | null
          generation_count?: number
          input_hash?: string | null
          model?: string | null
          observations?: Json | null
          prompt_version?: string | null
          suggestion?: string | null
          updated_at?: string
          user_id?: string
          week_start?: string
        }
        Relationships: [
          {
            foreignKeyName: "weekly_reviews_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      weight_logs: {
        Row: {
          created_at: string
          id: string
          logged_on: string
          updated_at: string
          user_id: string
          weight_kg: number
        }
        Insert: {
          created_at?: string
          id?: string
          logged_on: string
          updated_at?: string
          user_id: string
          weight_kg: number
        }
        Update: {
          created_at?: string
          id?: string
          logged_on?: string
          updated_at?: string
          user_id?: string
          weight_kg?: number
        }
        Relationships: [
          {
            foreignKeyName: "weight_logs_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      xp_events: {
        Row: {
          amount: number
          created_at: string
          id: string
          metadata: Json
          reason: string
          related_entity_id: string | null
          related_entity_type: string | null
          user_id: string
        }
        Insert: {
          amount: number
          created_at?: string
          id?: string
          metadata?: Json
          reason: string
          related_entity_id?: string | null
          related_entity_type?: string | null
          user_id: string
        }
        Update: {
          amount?: number
          created_at?: string
          id?: string
          metadata?: Json
          reason?: string
          related_entity_id?: string | null
          related_entity_type?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "xp_events_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      add_meal_entries: {
        Args: { p_eaten_on: string; p_items: Json; p_raw_input?: string | null }
        Returns: {
          carbs_g: number
          created_at: string
          eaten_on: string
          fat_g: number
          fat_level: string | null
          food_id: string | null
          grams: number | null
          id: string
          kcal: number
          meal: string
          name: string
          protein_g: number
          quantity: number | null
          raw_input: string | null
          source: string
          unit: string | null
          updated_at: string
          user_id: string
        }[]
        SetofOptions: {
          from: "*"
          to: "meal_entries"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      add_water_log: {
        Args: { p_amount_ml: number; p_logged_on: string }
        Returns: {
          amount_ml: number
          created_at: string
          id: string
          logged_on: string
          user_id: string
        }
        SetofOptions: {
          from: "*"
          to: "water_logs"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      add_water_log_with_id: {
        Args: { p_amount_ml: number; p_log_id: string; p_logged_on: string }
        Returns: {
          amount_ml: number
          created_at: string
          id: string
          logged_on: string
          user_id: string
        }
        SetofOptions: {
          from: "*"
          to: "water_logs"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      ai_claim_tool_call: {
        Args: { p_from: string; p_id: string; p_to: string }
        Returns: {
          applied_at: string | null
          args: Json | null
          assistant_message_id: string | null
          created_at: string
          decided_at: string | null
          error_code: string | null
          expires_at: string | null
          fingerprint: string
          id: string
          preview: Json
          provider_tool_use_id: string | null
          result: Json | null
          risk: string
          status: string
          thread_id: string
          tool_name: string
          tool_version: number
          undo: Json | null
          undo_expires_at: string | null
          undo_started_at: string | null
          undone_at: string | null
          user_id: string
          user_message_id: string
        }[]
        SetofOptions: {
          from: "*"
          to: "ai_tool_calls"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      ai_finish_tool_call: {
        Args: {
          p_error_code: string | null
          p_id: string
          p_result: Json | null
          p_status: string
          p_undo: Json | null
          p_undo_expires_at: string | null
        }
        Returns: {
          applied_at: string | null
          args: Json | null
          assistant_message_id: string | null
          created_at: string
          decided_at: string | null
          error_code: string | null
          expires_at: string | null
          fingerprint: string
          id: string
          preview: Json
          provider_tool_use_id: string | null
          result: Json | null
          risk: string
          status: string
          thread_id: string
          tool_name: string
          tool_version: number
          undo: Json | null
          undo_expires_at: string | null
          undo_started_at: string | null
          undone_at: string | null
          user_id: string
          user_message_id: string
        }
        SetofOptions: {
          from: "*"
          to: "ai_tool_calls"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      ai_link_tool_calls: {
        Args: { p_assistant_message_id: string; p_user_message_id: string }
        Returns: number
      }
      ai_record_tool_call: {
        Args: {
          p_args: Json | null
          p_expires_at: string | null
          p_fingerprint: string
          p_preview: Json | null
          p_provider_tool_use_id: string | null
          p_risk: string
          p_status: string
          p_thread_id: string
          p_tool_name: string
          p_tool_version: number
          p_user_message_id: string
        }
        Returns: {
          applied_at: string | null
          args: Json | null
          assistant_message_id: string | null
          created_at: string
          decided_at: string | null
          error_code: string | null
          expires_at: string | null
          fingerprint: string
          id: string
          preview: Json
          provider_tool_use_id: string | null
          result: Json | null
          risk: string
          status: string
          thread_id: string
          tool_name: string
          tool_version: number
          undo: Json | null
          undo_expires_at: string | null
          undo_started_at: string | null
          undone_at: string | null
          user_id: string
          user_message_id: string
        }
        SetofOptions: {
          from: "*"
          to: "ai_tool_calls"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      archive_task_with_progress: {
        Args: { p_task_id: string }
        Returns: string
      }
      bootstrap_user: {
        Args: never
        Returns: {
          ai_daily_limit: number
          avatar_url: string | null
          created_at: string
          current_rank_id: string | null
          display_name: string | null
          id: string
          locale: string
          onboarding_completed: boolean
          role: string
          timezone: string
          total_xp: number
          updated_at: string
        }
        SetofOptions: {
          from: "*"
          to: "profiles"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      calendar_feed_events: {
        Args: { p_token: string }
        Returns: {
          task_completed_at: string | null
          task_created_at: string
          task_date: string
          task_end: string | null
          task_id: string
          task_start: string | null
          task_status: string
          task_title: string
          task_updated_at: string
        }[]
      }
      claim_memory_revision: { Args: never; Returns: Json }
      claim_push_deliveries: {
        Args: { p_limit?: number; p_secret: string }
        Returns: {
          attempt: number
          auth: string
          delivery_id: number
          endpoint: string
          facts: Json
          kind: string
          p256dh: string
          ttl_seconds: number
        }[]
      }
      claim_weekly_review_generation: {
        Args: { p_week_start: string }
        Returns: Json
      }
      complete_onboarding: {
        Args: {
          p_answers: Json
          p_draft_created_at?: string
          p_draft_expires_at?: string
          p_draft_id: string
          p_preview: Json
          p_schema_version: number
          p_source_platform: string
        }
        Returns: Json
      }
      consume_ai_daily_usage: { Args: never; Returns: Json }
      create_calendar_feed: {
        Args: never
        Returns: {
          created_at: string
          replaced: boolean
          token: string
          token_prefix: string
        }[]
      }
      create_personal_api_key: {
        Args: { p_name: string }
        Returns: {
          created_at: string
          id: string
          key: string
          key_prefix: string
          name: string
        }[]
      }
      create_recurring_task: {
        Args: {
          p_category: string
          p_color: string
          p_description: string | null
          p_end_time: string | null
          p_ends_on: string | null
          p_kind: string
          p_month_day: number | null
          p_priority: string
          p_start_date: string
          p_start_time: string | null
          p_title: string
          p_weekdays: number[] | null
        }
        Returns: {
          occurrence_date: string
          recurrence_id: string
          task_id: string
        }[]
      }
      create_task_with_id: {
        Args: {
          p_category: string
          p_color: string
          p_description: string | null
          p_due_date: string | null
          p_end_time: string | null
          p_priority: string
          p_start_time: string | null
          p_task_id: string
          p_title: string
        }
        Returns: string
      }
      create_task_with_label: {
        Args: {
          p_category: string
          p_color: string
          p_description: string | null
          p_due_date: string | null
          p_end_time: string | null
          p_priority: string
          p_start_time: string | null
          p_title: string
        }
        Returns: string
      }
      delete_calendar_feed: { Args: never; Returns: boolean }
      delete_food: { Args: { p_food_id: string }; Returns: undefined }
      delete_google_calendar_account: {
        Args: { p_account_id: string }
        Returns: boolean
      }
      delete_google_calendar_connection: { Args: never; Returns: boolean }
      delete_meal_entry: { Args: { p_entry_id: string }; Returns: undefined }
      delete_push_subscription: {
        Args: { p_endpoint: string }
        Returns: boolean
      }
      delete_saved_meal: {
        Args: { p_saved_meal_id: string }
        Returns: undefined
      }
      delete_task_with_progress: {
        Args: { p_task_id: string }
        Returns: undefined
      }
      delete_water_log: { Args: { p_log_id: string }; Returns: undefined }
      delete_weather_location: { Args: never; Returns: boolean }
      delete_weight_log: { Args: { p_logged_on: string }; Returns: undefined }
      enqueue_test_push: { Args: { p_endpoint: string }; Returns: number }
      ensure_recurring_tasks: {
        Args: { p_from: string; p_to: string }
        Returns: number
      }
      get_ai_usage: { Args: never; Returns: Json }
      get_ai_web_search_usage: { Args: never; Returns: Json }
      get_calendar_feed: {
        Args: never
        Returns: {
          created_at: string
          last_fetched_at: string | null
          token_prefix: string
        }[]
      }
      get_google_calendar_account_credentials: {
        Args: { p_account_id?: string | null }
        Returns: Json
      }
      get_google_calendar_credentials: { Args: never; Returns: Json }
      get_google_calendar_display_settings: { Args: never; Returns: Json }
      get_google_calendar_status: { Args: never; Returns: Json }
      get_notification_preferences: {
        Args: never
        Returns: {
          daily_summary: boolean
          daily_summary_time: string
          quiet_end: string
          quiet_hours: boolean
          quiet_start: string
          streak_warning: boolean
          streak_warning_time: string
          task_reminders: boolean
          timezone: string
        }[]
      }
      get_notification_settings: {
        Args: never
        Returns: {
          daily_summary: boolean
          daily_summary_time: string
          day_close: boolean
          meal_breakfast_time: string | null
          meal_dinner_time: string | null
          meal_lunch_time: string | null
          meal_reminder: boolean
          quiet_end: string
          quiet_hours: boolean
          quiet_start: string
          streak_warning: boolean
          streak_warning_time: string
          task_lead_minutes: number
          task_reminders: boolean
          task_repeat: boolean
          task_repeat_minutes: number
          timezone: string
          water_reminder: boolean
          water_reminder_times: string[]
          weekly_review: boolean
          weekly_review_time: string
        }[]
      }
      get_nutrition_day: { Args: { p_day: string }; Returns: Json }
      get_nutrition_week: {
        Args: { p_end_date: string }
        Returns: {
          carbs_g: number
          day: string
          entry_count: number
          fat_g: number
          kcal: number
          protein_g: number
          water_ml: number
          weight_kg: number | null
        }[]
      }
      get_task_dashboard_analytics: {
        Args: { p_today: string }
        Returns: {
          best_streak: number
          current_streak: number
          recent_days: Json
          total_xp: number
          week_days: Json
        }[]
      }
      get_task_reminder_settings: {
        Args: { p_recurrence_id?: string | null; p_task_id?: string | null }
        Returns: {
          active: boolean
          default_lead: number
          series_lead: number | null
          task_lead: number | null
        }[]
      }
      get_weekly_review: { Args: { p_week_start: string }; Returns: Json }
      is_agent_test_account: { Args: never; Returns: boolean }
      list_google_calendar_accounts: {
        Args: never
        Returns: {
          calendar_ids: string[] | null
          connected_at: string
          created_at: string
          google_email: string
          google_sub: string
          id: string
          is_default: boolean
          last_error: string | null
          scopes: string[]
          status: string
        }[]
      }
      list_personal_api_keys: {
        Args: never
        Returns: {
          created_at: string
          id: string
          key_prefix: string
          last_used_at: string | null
          name: string
          revoked_at: string | null
        }[]
      }
      list_tasks_in_date_range: {
        Args: {
          p_cursor_due_date?: string | null
          p_cursor_id?: string | null
          p_from: string
          p_limit?: number
          p_to: string
        }
        Returns: {
          category: string
          color: string | null
          completed_at: string | null
          created_at: string
          description: string | null
          due_date: string
          end_time: string | null
          id: string
          occurrence_date: string | null
          priority: string
          recurrence_active: boolean | null
          recurrence_ends_on: string | null
          recurrence_id: string | null
          recurrence_kind: string | null
          recurrence_month_day: number | null
          recurrence_weekdays: number[] | null
          start_time: string | null
          status: string
          title: string
          xp_reward: number
        }[]
      }
      mark_google_calendar_account_needs_reauth: {
        Args: {
          p_account_id: string
          p_expected_ciphertext?: string | null
          p_reason: string
        }
        Returns: boolean
      }
      mark_google_calendar_needs_reauth: {
        Args: { p_expected_ciphertext?: string | null; p_reason: string }
        Returns: undefined
      }
      personal_api_add_water: {
        Args: {
          p_amount_ml: number
          p_idempotency_key?: string | null
          p_key: string
        }
        Returns: {
          added_ml: number
          day_total_ml: number
          replayed: boolean
          target_ml: number | null
          water_date: string
          water_log_id: string
        }[]
      }
      personal_api_create_task: {
        Args: {
          p_due_date: string
          p_end_time?: string | null
          p_idempotency_key?: string | null
          p_key: string
          p_start_time?: string | null
          p_title: string
        }
        Returns: {
          replayed: boolean
          task_date: string
          task_end: string | null
          task_id: string
          task_start: string | null
          task_title: string
        }[]
      }
      recalculate_user_progress: {
        Args: { target_user_id: string }
        Returns: undefined
      }
      record_ai_web_searches: { Args: { p_count: number }; Returns: number }
      refund_ai_daily_usage: { Args: never; Returns: undefined }
      replace_google_calendar_account_token: {
        Args: {
          p_account_id: string
          p_ciphertext: string
          p_expected_ciphertext: string
          p_key_id: string
        }
        Returns: boolean
      }
      replace_google_calendar_token: {
        Args: {
          p_ciphertext: string
          p_expected_ciphertext: string
          p_key_id: string
        }
        Returns: boolean
      }
      report_push_deliveries: {
        Args: { p_results: Json; p_secret: string }
        Returns: number
      }
      resolve_ai_daily_limit: { Args: { p_role: string }; Returns: number }
      restore_task_with_progress: {
        Args: { p_task_id: string }
        Returns: string
      }
      revoke_personal_api_key: { Args: { p_key_id: string }; Returns: boolean }
      save_google_calendar_account: {
        Args: {
          p_ciphertext: string
          p_google_email: string
          p_google_sub: string
          p_key_id: string
          p_scopes: string[]
        }
        Returns: Json
      }
      save_google_calendar_connection: {
        Args: {
          p_ciphertext: string
          p_google_email: string
          p_google_sub: string
          p_key_id: string
          p_scopes: string[]
        }
        Returns: undefined
      }
      save_notification_settings: {
        Args: {
          p_daily_summary: boolean
          p_daily_summary_time: string
          p_day_close: boolean
          p_meal_breakfast_time: string | null
          p_meal_dinner_time: string | null
          p_meal_lunch_time: string | null
          p_meal_reminder: boolean
          p_quiet_end: string
          p_quiet_hours: boolean
          p_quiet_start: string
          p_streak_warning: boolean
          p_streak_warning_time: string
          p_task_lead_minutes: number
          p_task_reminders: boolean
          p_task_repeat: boolean
          p_task_repeat_minutes: number
          p_water_reminder: boolean
          p_water_reminder_times: string[]
          p_weekly_review: boolean
          p_weekly_review_time: string
        }
        Returns: {
          daily_summary: boolean
          daily_summary_time: string
          day_close: boolean
          meal_breakfast_time: string | null
          meal_dinner_time: string | null
          meal_lunch_time: string | null
          meal_reminder: boolean
          quiet_end: string
          quiet_hours: boolean
          quiet_start: string
          streak_warning: boolean
          streak_warning_time: string
          task_lead_minutes: number
          task_reminders: boolean
          task_repeat: boolean
          task_repeat_minutes: number
          timezone: string
          water_reminder: boolean
          water_reminder_times: string[]
          weekly_review: boolean
          weekly_review_time: string
        }[]
      }
      save_recipe: {
        Args: {
          p_ingredients: Json
          p_name: string
          p_recipe_id: string | null
          p_servings: number | null
          p_total_grams: number | null
          p_unit: string | null
        }
        Returns: {
          aliases: string[]
          barcode: string | null
          carbs_g: number
          created_at: string
          fat_g: number
          id: string
          kcal: number
          name: string
          protein_g: number
          recipe_servings: number | null
          recipe_total_grams: number | null
          recipe_unit: string | null
          serving_description: string | null
          serving_grams: number | null
          source: string
          updated_at: string
          user_id: string
        }
        SetofOptions: {
          from: "*"
          to: "foods"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      save_saved_meal: {
        Args: { p_items: Json; p_name: string; p_saved_meal_id: string | null }
        Returns: {
          created_at: string
          id: string
          name: string
          updated_at: string
          user_id: string
        }
        SetofOptions: {
          from: "*"
          to: "saved_meals"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      save_weather_location: {
        Args: {
          p_country_code?: string | null
          p_latitude: number
          p_longitude: number
          p_name: string
          p_place_id: number
          p_region?: string | null
        }
        Returns: undefined
      }
      save_memory_document: {
        Args: {
          p_content: string
          p_expected_version: number
          p_ops?: Json
          p_source?: string
          p_user_message_id?: string | null
        }
        Returns: Json
      }
      save_weekly_review: {
        Args: {
          p_input_hash: string
          p_model?: string | null
          p_observations: Json
          p_prompt_version?: string | null
          p_suggestion: string
          p_week_start: string
        }
        Returns: string
      }
      set_google_calendar_account_display_calendars: {
        Args: { p_account_id: string; p_calendar_ids: string[] | null }
        Returns: boolean
      }
      set_google_calendar_default_account: {
        Args: { p_account_id: string }
        Returns: boolean
      }
      set_google_calendar_display_calendars: {
        Args: { p_calendar_ids: string[] | null }
        Returns: boolean
      }
      set_google_calendar_display_selections: {
        Args: { p_selections: Json }
        Returns: boolean
      }
      set_memory_enabled: { Args: { p_enabled: boolean }; Returns: boolean }
      set_recurrence_reminder_lead: {
        Args: { p_lead_minutes: number | null; p_recurrence_id: string }
        Returns: undefined
      }
      set_task_completion: {
        Args: { p_completed: boolean; p_task_id: string }
        Returns: undefined
      }
      set_task_reminder_lead: {
        Args: { p_lead_minutes: number | null; p_task_id: string }
        Returns: undefined
      }
      stop_task_recurrence: {
        Args: { p_recurrence_id: string }
        Returns: number
      }
      track_product_event: {
        Args: {
          p_event_type: string
          p_metadata?: Json
          p_source_platform?: string
        }
        Returns: string
      }
      update_meal_entry: {
        Args: {
          p_carbs_g: number | null
          p_eaten_on: string
          p_entry_id: string
          p_fat_g: number | null
          p_grams: number | null
          p_kcal: number
          p_meal: string
          p_name: string
          p_protein_g: number | null
          p_quantity: number | null
          p_unit: string | null
        }
        Returns: {
          carbs_g: number
          created_at: string
          eaten_on: string
          fat_g: number
          fat_level: string | null
          food_id: string | null
          grams: number | null
          id: string
          kcal: number
          meal: string
          name: string
          protein_g: number
          quantity: number | null
          raw_input: string | null
          source: string
          unit: string | null
          updated_at: string
          user_id: string
        }
        SetofOptions: {
          from: "*"
          to: "meal_entries"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      update_notification_preferences: {
        Args: {
          p_daily_summary: boolean
          p_daily_summary_time: string
          p_quiet_end: string
          p_quiet_hours: boolean
          p_quiet_start: string
          p_streak_warning: boolean
          p_streak_warning_time: string
          p_task_reminders: boolean
        }
        Returns: {
          daily_summary: boolean
          daily_summary_time: string
          quiet_end: string
          quiet_hours: boolean
          quiet_start: string
          streak_warning: boolean
          streak_warning_time: string
          task_reminders: boolean
          timezone: string
        }[]
      }
      update_task_recurrence: {
        Args: {
          p_category: string
          p_color: string
          p_description: string | null
          p_end_time: string | null
          p_ends_on: string | null
          p_kind: string
          p_month_day: number | null
          p_priority: string
          p_recurrence_id: string
          p_start_time: string | null
          p_title: string
          p_weekdays: number[] | null
        }
        Returns: undefined
      }
      update_task_with_label: {
        Args: {
          p_category: string
          p_color: string
          p_description: string | null
          p_due_date: string | null
          p_end_time: string | null
          p_priority: string
          p_start_time: string | null
          p_task_id: string
          p_title: string
        }
        Returns: undefined
      }
      update_user_preferences: {
        Args: {
          p_ai_tone: string
          p_main_struggle: string
          p_motivation_driver: string
          p_planning_style: string
          p_proactivity_level: string
          p_source_platform?: string
          p_support_style: string
        }
        Returns: Json
      }
      upsert_food: {
        Args: {
          p_aliases: string[] | null
          p_barcode: string | null
          p_carbs_g: number | null
          p_fat_g: number | null
          p_food_id: string | null
          p_kcal: number
          p_name: string
          p_protein_g: number | null
          p_serving_description: string | null
          p_serving_grams: number | null
          p_source: string
        }
        Returns: {
          aliases: string[]
          barcode: string | null
          carbs_g: number
          created_at: string
          fat_g: number
          id: string
          kcal: number
          name: string
          protein_g: number
          recipe_servings: number | null
          recipe_total_grams: number | null
          recipe_unit: string | null
          serving_description: string | null
          serving_grams: number | null
          source: string
          updated_at: string
          user_id: string
        }
        SetofOptions: {
          from: "*"
          to: "foods"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      upsert_nutrition_profile: {
        Args: {
          p_activity_level: string
          p_birth_date: string
          p_carbs_g_target: number
          p_fat_g_target: number
          p_goal: string
          p_height_cm: number
          p_kcal_target: number
          p_protein_g_target: number
          p_sex: string
          p_targets_overridden: boolean
          p_water_ml_target: number
        }
        Returns: {
          activity_level: string
          birth_date: string
          carbs_g_target: number
          created_at: string
          fat_g_target: number
          goal: string
          height_cm: number
          kcal_target: number
          protein_g_target: number
          sex: string
          targets_overridden: boolean
          updated_at: string
          user_id: string
          water_ml_target: number
        }
        SetofOptions: {
          from: "*"
          to: "nutrition_profiles"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      upsert_push_subscription: {
        Args: { p_auth: string; p_endpoint: string; p_p256dh: string }
        Returns: undefined
      }
      upsert_weight_log: {
        Args: { p_logged_on: string; p_weight_kg: number }
        Returns: {
          created_at: string
          id: string
          logged_on: string
          updated_at: string
          user_id: string
          weight_kg: number
        }
        SetofOptions: {
          from: "*"
          to: "weight_logs"
          isOneToOne: true
          isSetofReturn: false
        }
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
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never,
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
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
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
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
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
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never,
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
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never,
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
