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
          latency_ms: number | null
          memory_count: number
          message_id: string | null
          model: string | null
          output_tokens: number | null
          prompt_version: string | null
          route: string
          route_type: string
          success: boolean
          thread_id: string | null
          total_tokens: number | null
          user_id: string
        }
        Insert: {
          context_unavailable_count?: number
          created_at?: string
          error_message?: string | null
          error_type?: string | null
          has_enough_signal?: boolean | null
          id?: string
          input_tokens?: number | null
          latency_ms?: number | null
          memory_count?: number
          message_id?: string | null
          model?: string | null
          output_tokens?: number | null
          prompt_version?: string | null
          route?: string
          route_type: string
          success?: boolean
          thread_id?: string | null
          total_tokens?: number | null
          user_id: string
        }
        Update: {
          context_unavailable_count?: number
          created_at?: string
          error_message?: string | null
          error_type?: string | null
          has_enough_signal?: boolean | null
          id?: string
          input_tokens?: number | null
          latency_ms?: number | null
          memory_count?: number
          message_id?: string | null
          model?: string | null
          output_tokens?: number | null
          prompt_version?: string | null
          route?: string
          route_type?: string
          success?: boolean
          thread_id?: string | null
          total_tokens?: number | null
          user_id?: string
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
      ai_usage_daily: {
        Row: {
          created_at: string
          request_count: number
          updated_at: string
          usage_date: string
          user_id: string
        }
        Insert: {
          created_at?: string
          request_count?: number
          updated_at?: string
          usage_date: string
          user_id: string
        }
        Update: {
          created_at?: string
          request_count?: number
          updated_at?: string
          usage_date?: string
          user_id?: string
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
          priority: string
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
          priority?: string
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
          priority?: string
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
      delete_task_with_progress: {
        Args: { p_task_id: string }
        Returns: undefined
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
          priority: string
          start_time: string | null
          status: string
          title: string
          xp_reward: number
        }[]
      }
      recalculate_user_progress: {
        Args: { target_user_id: string }
        Returns: undefined
      }
      refund_ai_daily_usage: { Args: never; Returns: undefined }
      resolve_ai_daily_limit: { Args: { p_role: string }; Returns: number }
      restore_task_with_progress: {
        Args: { p_task_id: string }
        Returns: string
      }
      set_task_completion: {
        Args: { p_completed: boolean; p_task_id: string }
        Returns: undefined
      }
      track_product_event: {
        Args: {
          p_event_type: string
          p_metadata?: Json
          p_source_platform?: string
        }
        Returns: string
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
