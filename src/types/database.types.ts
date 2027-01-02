/**
 * Database Types
 * Story 1.2: Supabase Project Setup and Database Schema
 *
 * TypeScript types for Supabase database schema
 * Generated from: supabase/migrations/001_initial_schema.sql
 *
 * To regenerate these types from your Supabase project:
 * 1. Install Supabase CLI: npm install -g supabase
 * 2. Link to your project: supabase link --project-ref <your-project-ref>
 * 3. Generate types: supabase gen types typescript --linked > src/types/database.types.ts
 */

import type { StoredCategoryName } from '@/lib/categories/categoryName';
import type { SystemCategoryKey } from '@/lib/categories/systemCategories';

export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

// ============================================================================
// ENUMS
// ============================================================================

export type TransactionType = 'income' | 'expense';

export type InsightType =
  | 'spending_increase'
  | 'budget_recommendation'
  | 'unusual_expense'
  | 'positive_reinforcement'
  | 'spending_anomaly'
  | 'new_high_spend_category';

export type SubscriptionStatus = 'active' | 'unused' | 'dismissed' | 'kept';

export type SubscriptionFrequency = 'weekly' | 'monthly' | 'quarterly' | 'annual';

export type HouseholdRole = 'admin' | 'member'; // Story 13.1

export type InvitationStatus = 'pending' | 'accepted' | 'revoked'; // Story 13.2

export type VisibilityLevel = 'shared' | 'category_only' | 'private'; // Story 13.4
export type HouseholdPreset = 'newlyweds' | 'roommates' | 'partners' | 'custom'; // Story 13.4

// ============================================================================
// DATABASE INTERFACE
// ============================================================================

export interface Database {
  public: {
    Tables: {
      categories: {
        Row: {
          id: string;
          user_id: string;
          name: StoredCategoryName;
          color: string;
          type: TransactionType;
          is_predefined: boolean;
          household_id: string | null; // Story 13.5 (shared category when set)
          visibility_level: VisibilityLevel; // Story 13.4
          system_key: SystemCategoryKey | null; // Phase D: set when our code made it
          created_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          name: string;
          color: string;
          type: TransactionType;
          is_predefined?: boolean;
          household_id?: string | null; // Story 13.5
          visibility_level?: VisibilityLevel; // Story 13.4
          system_key?: SystemCategoryKey | null; // Phase D
          created_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          name?: string;
          color?: string;
          type?: TransactionType;
          is_predefined?: boolean;
          household_id?: string | null; // Story 13.5
          visibility_level?: VisibilityLevel; // Story 13.4
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'categories_user_id_fkey';
            columns: ['user_id'];
            referencedRelation: 'users';
            referencedColumns: ['id'];
          },
        ];
      };
      transactions: {
        Row: {
          id: string;
          user_id: string;
          category_id: string;
          amount: number;
          type: TransactionType;
          date: string; // ISO date string
          notes: string | null;
          currency: string; // ISO 4217 currency code (Story 10-6)
          exchange_rate: number | null; // Rate at time of entry (Story 10-6)
          household_id: string | null; // Story 13.5 (shared-category transaction when set)
          allowance_id: string | null; // Story 13.6 (private allowance spending when set)
          goal_contribution_id: string | null; // Story 13.9 (Savings expense from a goal contribution)
          // Currencies (migration 20261217100000). The DATABASE owns these: a trigger
          // fills them on every write, and only the server's ECB conversion changes
          // them. So they are in Row and deliberately NOT in Insert or Update.
          conversion_status: 'converted' | 'pending';
          entry_base_currency: string;
          entry_rate: number | null;
          entry_rate_date: string | null;
          base_currency: string | null;
          base_rate: number | null;
          base_rate_date: string | null;
          base_amount: number | null;
          household_currency: string | null;
          household_rate: number | null;
          household_rate_date: string | null;
          household_amount: number | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          category_id: string;
          amount: number;
          type: TransactionType;
          date?: string;
          notes?: string | null;
          currency?: string; // Defaults to 'EUR' (Story 10-6)
          exchange_rate?: number | null; // Story 10-6
          household_id?: string | null; // Story 13.5
          allowance_id?: string | null; // Story 13.6
          goal_contribution_id?: string | null; // Story 13.9
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          category_id?: string;
          amount?: number;
          type?: TransactionType;
          date?: string;
          notes?: string | null;
          currency?: string; // Story 10-6
          exchange_rate?: number | null; // Story 10-6
          household_id?: string | null; // Story 13.5
          allowance_id?: string | null; // Story 13.6
          goal_contribution_id?: string | null; // Story 13.9
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'transactions_user_id_fkey';
            columns: ['user_id'];
            referencedRelation: 'users';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'transactions_category_id_fkey';
            // household_id is not in the foreign key. It is here because a join is typed
            // `| null` only when one of these columns is nullable, and this join IS null
            // when the person cannot read the category (lib/categories/noCategory.ts).
            columns: ['category_id', 'household_id'];
            referencedRelation: 'categories';
            referencedColumns: ['id'];
          },
        ];
      };
      insights: {
        Row: {
          id: string;
          user_id: string;
          title: string;
          description: string;
          type: InsightType;
          priority: number;
          is_dismissed: boolean;
          metadata: Json | null;
          created_at: string;
          view_count: number;
          first_viewed_at: string | null;
          last_viewed_at: string | null;
          dismissed_at: string | null;
          metadata_expanded_count: number;
          last_metadata_expanded_at: string | null;
        };
        Insert: {
          id?: string;
          user_id: string;
          title: string;
          description: string;
          type: InsightType;
          priority?: number;
          is_dismissed?: boolean;
          metadata?: Json | null;
          created_at?: string;
          view_count?: number;
          first_viewed_at?: string | null;
          last_viewed_at?: string | null;
          dismissed_at?: string | null;
          metadata_expanded_count?: number;
          last_metadata_expanded_at?: string | null;
        };
        Update: {
          id?: string;
          user_id?: string;
          title?: string;
          description?: string;
          type?: InsightType;
          priority?: number;
          is_dismissed?: boolean;
          metadata?: Json | null;
          created_at?: string;
          view_count?: number;
          first_viewed_at?: string | null;
          last_viewed_at?: string | null;
          dismissed_at?: string | null;
          metadata_expanded_count?: number;
          last_metadata_expanded_at?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: 'insights_user_id_fkey';
            columns: ['user_id'];
            referencedRelation: 'users';
            referencedColumns: ['id'];
          },
        ];
      };
      user_profiles: {
        Row: {
          id: string;
          display_name: string | null;
          profile_picture_url: string | null;
          preferences: Json;
          analytics_viewer: boolean;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id: string;
          display_name?: string | null;
          profile_picture_url?: string | null;
          preferences?: Json;
          analytics_viewer?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          display_name?: string | null;
          profile_picture_url?: string | null;
          preferences?: Json;
          analytics_viewer?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'user_profiles_id_fkey';
            columns: ['id'];
            referencedRelation: 'users';
            referencedColumns: ['id'];
          },
        ];
      };
      analytics_events: {
        Row: {
          id: string;
          user_id: string;
          event_name: string;
          event_properties: Json;
          timestamp: string;
          session_id: string | null;
          device_type: 'mobile' | 'tablet' | 'desktop' | null;
        };
        Insert: {
          id?: string;
          user_id: string;
          event_name: string;
          event_properties?: Json;
          timestamp?: string;
          session_id?: string | null;
          device_type?: 'mobile' | 'tablet' | 'desktop' | null;
        };
        Update: {
          id?: string;
          user_id?: string;
          event_name?: string;
          event_properties?: Json;
          timestamp?: string;
          session_id?: string | null;
          device_type?: 'mobile' | 'tablet' | 'desktop' | null;
        };
        Relationships: [
          {
            foreignKeyName: 'analytics_events_user_id_fkey';
            columns: ['user_id'];
            referencedRelation: 'users';
            referencedColumns: ['id'];
          },
        ];
      };
      user_feature_state: {
        Row: {
          user_id: string;
          transactions_count: number;
          days_active: number;
          features_unlocked: string[];
          last_active_date: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          user_id: string;
          transactions_count?: number;
          days_active?: number;
          features_unlocked?: string[];
          last_active_date?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          user_id?: string;
          transactions_count?: number;
          days_active?: number;
          features_unlocked?: string[];
          last_active_date?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'user_feature_state_user_id_fkey';
            columns: ['user_id'];
            referencedRelation: 'users';
            referencedColumns: ['id'];
          },
        ];
      };
      detected_subscriptions: {
        Row: {
          id: string;
          user_id: string;
          merchant_pattern: string;
          estimated_amount: number;
          currency: string;
          frequency: SubscriptionFrequency;
          last_seen_at: string;
          status: SubscriptionStatus;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          merchant_pattern: string;
          estimated_amount: number;
          currency?: string;
          frequency: SubscriptionFrequency;
          last_seen_at: string;
          status?: SubscriptionStatus;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          merchant_pattern?: string;
          estimated_amount?: number;
          currency?: string;
          frequency?: SubscriptionFrequency;
          last_seen_at?: string;
          status?: SubscriptionStatus;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'detected_subscriptions_user_id_fkey';
            columns: ['user_id'];
            referencedRelation: 'users';
            referencedColumns: ['id'];
          },
        ];
      };
      weekly_digests: {
        Row: {
          id: string;
          user_id: string;
          week_start: string;
          week_end: string;
          total_spending: number;
          previous_week_spending: number;
          spending_change_pct: number;
          top_categories: Json;
          actionable_highlight: string;
          currency: string;
          generated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          week_start: string;
          week_end: string;
          total_spending: number;
          previous_week_spending: number;
          spending_change_pct: number;
          top_categories?: Json;
          actionable_highlight?: string;
          currency?: string;
          generated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          week_start?: string;
          week_end?: string;
          total_spending?: number;
          previous_week_spending?: number;
          spending_change_pct?: number;
          top_categories?: Json;
          actionable_highlight?: string;
          currency?: string;
          generated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'weekly_digests_user_id_fkey';
            columns: ['user_id'];
            referencedRelation: 'users';
            referencedColumns: ['id'];
          },
        ];
      };
      user_sessions: {
        Row: {
          id: string;
          user_id: string;
          session_token: string;
          device_name: string;
          device_type: 'mobile' | 'tablet' | 'desktop';
          browser: string | null;
          ip_address: string | null;
          last_active: string;
          created_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          session_token: string;
          device_name?: string;
          device_type?: 'mobile' | 'tablet' | 'desktop';
          browser?: string | null;
          ip_address?: string | null;
          last_active?: string;
          created_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          session_token?: string;
          device_name?: string;
          device_type?: 'mobile' | 'tablet' | 'desktop';
          browser?: string | null;
          ip_address?: string | null;
          last_active?: string;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'user_sessions_user_id_fkey';
            columns: ['user_id'];
            referencedRelation: 'users';
            referencedColumns: ['id'];
          },
        ];
      };
      push_subscriptions: {
        Row: {
          id: string;
          user_id: string;
          endpoint: string;
          p256dh: string;
          auth: string;
          created_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          endpoint: string;
          p256dh: string;
          auth: string;
          created_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          endpoint?: string;
          p256dh?: string;
          auth?: string;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'push_subscriptions_user_id_fkey';
            columns: ['user_id'];
            referencedRelation: 'users';
            referencedColumns: ['id'];
          },
        ];
      };
      recovery_plans: {
        Row: {
          id: string;
          user_id: string;
          start_date: string;
          end_date: string;
          status: RecoveryPlanStatus;
          targets: Json;
          left_out_category_ids: string[];
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          start_date: string;
          end_date: string;
          status?: RecoveryPlanStatus;
          targets: Json;
          left_out_category_ids?: string[];
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          start_date?: string;
          end_date?: string;
          status?: RecoveryPlanStatus;
          targets?: Json;
          left_out_category_ids?: string[];
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'recovery_plans_user_id_fkey';
            columns: ['user_id'];
            referencedRelation: 'users';
            referencedColumns: ['id'];
          },
        ];
      };
      // Story 13.1: Household Collaboration foundation
      households: {
        Row: {
          id: string;
          name: string;
          created_by: string;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          name: string;
          created_by: string;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          name?: string;
          created_by?: string;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'households_created_by_fkey';
            columns: ['created_by'];
            referencedRelation: 'users';
            referencedColumns: ['id'];
          },
        ];
      };
      household_members: {
        Row: {
          id: string;
          household_id: string;
          user_id: string;
          role: HouseholdRole;
          preset: HouseholdPreset | null; // Story 13.4
          contribution_percentage: number | null; // Story 13.7
          joined_at: string;
        };
        Insert: {
          id?: string;
          household_id: string;
          user_id: string;
          role?: HouseholdRole;
          preset?: HouseholdPreset | null; // Story 13.4
          contribution_percentage?: number | null; // Story 13.7
          joined_at?: string;
        };
        Update: {
          id?: string;
          household_id?: string;
          user_id?: string;
          role?: HouseholdRole;
          preset?: HouseholdPreset | null; // Story 13.4
          contribution_percentage?: number | null; // Story 13.7
          joined_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'household_members_household_id_fkey';
            columns: ['household_id'];
            referencedRelation: 'households';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'household_members_user_id_fkey';
            columns: ['user_id'];
            referencedRelation: 'users';
            referencedColumns: ['id'];
          },
        ];
      };
      // Story 13.2: Household invitations
      household_invitations: {
        Row: {
          id: string;
          household_id: string;
          email: string;
          token: string;
          status: InvitationStatus;
          invited_by: string | null;
          expires_at: string;
          accepted_by: string | null;
          accepted_at: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          household_id: string;
          email: string;
          token?: string;
          status?: InvitationStatus;
          invited_by?: string | null;
          expires_at: string;
          accepted_by?: string | null;
          accepted_at?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          household_id?: string;
          email?: string;
          token?: string;
          status?: InvitationStatus;
          invited_by?: string | null;
          expires_at?: string;
          accepted_by?: string | null;
          accepted_at?: string | null;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'household_invitations_household_id_fkey';
            columns: ['household_id'];
            referencedRelation: 'households';
            referencedColumns: ['id'];
          },
        ];
      };
      // Story 13.6: Personal allowances (private budget within a household — owner-only RLS)
      personal_allowances: {
        Row: {
          id: string;
          user_id: string;
          household_id: string;
          monthly_amount: number;
          currency: string;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          household_id: string;
          monthly_amount?: number;
          currency?: string;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          household_id?: string;
          monthly_amount?: number;
          currency?: string;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'personal_allowances_household_id_fkey';
            columns: ['household_id'];
            referencedRelation: 'households';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'personal_allowances_user_id_fkey';
            columns: ['user_id'];
            referencedRelation: 'users';
            referencedColumns: ['id'];
          },
        ];
      };
      // Story 14.1: Values-based spending plan (owner-only). Table is `user_values`.
      user_values: {
        Row: {
          id: string;
          user_id: string;
          name: string;
          priority: number;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          name: string;
          priority?: number;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          name?: string;
          priority?: number;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'user_values_user_id_fkey';
            columns: ['user_id'];
            referencedRelation: 'users';
            referencedColumns: ['id'];
          },
        ];
      };
      category_budgets: {
        Row: {
          id: string;
          user_id: string;
          household_id: string | null;
          category_id: string;
          period: 'monthly';
          limit_amount: number;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          household_id?: string | null;
          category_id: string;
          period?: 'monthly';
          limit_amount: number;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          household_id?: string | null;
          category_id?: string;
          period?: 'monthly';
          limit_amount?: number;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'category_budgets_user_id_fkey';
            columns: ['user_id'];
            referencedRelation: 'users';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'category_budgets_category_id_fkey';
            columns: ['category_id'];
            referencedRelation: 'categories';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'category_budgets_household_id_fkey';
            columns: ['household_id'];
            referencedRelation: 'households';
            referencedColumns: ['id'];
          },
        ];
      };
      streaks: {
        Row: {
          id: string;
          user_id: string;
          current_streak: number;
          longest_streak: number;
          weekly_streak: number;
          last_log_date: string | null;
          last_log_week: string | null;
          freeze_used_on: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          current_streak?: number;
          longest_streak?: number;
          weekly_streak?: number;
          last_log_date?: string | null;
          last_log_week?: string | null;
          freeze_used_on?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          current_streak?: number;
          longest_streak?: number;
          weekly_streak?: number;
          last_log_date?: string | null;
          last_log_week?: string | null;
          freeze_used_on?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'streaks_user_id_fkey';
            columns: ['user_id'];
            referencedRelation: 'users';
            referencedColumns: ['id'];
          },
        ];
      };
      wishlist_items: {
        Row: {
          id: string;
          user_id: string;
          category_id: string | null;
          name: string;
          price: number;
          status: 'active' | 'purchased' | 'removed';
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          category_id?: string | null;
          name: string;
          price: number;
          status?: 'active' | 'purchased' | 'removed';
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          category_id?: string | null;
          name?: string;
          price?: number;
          status?: 'active' | 'purchased' | 'removed';
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'wishlist_items_user_id_fkey';
            columns: ['user_id'];
            referencedRelation: 'users';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'wishlist_items_category_id_fkey';
            columns: ['category_id'];
            referencedRelation: 'categories';
            referencedColumns: ['id'];
          },
        ];
      };
      value_categories: {
        Row: {
          id: string;
          user_id: string;
          value_id: string;
          category_id: string;
          created_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          value_id: string;
          category_id: string;
          created_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          value_id?: string;
          category_id?: string;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'value_categories_value_id_fkey';
            columns: ['value_id'];
            referencedRelation: 'user_values';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'value_categories_category_id_fkey';
            columns: ['category_id'];
            referencedRelation: 'categories';
            referencedColumns: ['id'];
          },
        ];
      };
    };
    Views: {
      [_ in never]: never;
    };
    Functions: {
      seed_user_categories: {
        Args: {
          target_user_id: string;
        };
        Returns: void;
      };
      // Story 15.7: atomic feature-activity increment (migration 040)
      record_feature_activity: {
        Args: {
          p_today: string;
        };
        Returns: void;
      };
      // Story 13.4: aggregate totals for shared + category_only categories (private excluded)
      household_category_totals: {
        Args: {
          p_household_id: string;
        };
        Returns: {
          category_id: string;
          category_name: StoredCategoryName;
          visibility_level: VisibilityLevel;
          total: number;
          currency: string;
          pending_count: number;
        }[];
      };
      // Story 13.7: per-member percentage + contributed total (sums, never rows)
      household_contributions: {
        Args: {
          p_household_id: string;
        };
        Returns: {
          user_id: string;
          email: string;
          contribution_percentage: number | null;
          contributed: number;
          currency: string;
          pending_count: number;
        }[];
      };
      // Story 13.2 follow-up: resolve an email to its auth.users id (service-role only)
      user_id_by_email: {
        Args: {
          p_email: string;
        };
        Returns: string | null;
      };
      // Story 13.9: per-member contributed totals for a shared goal (sums, never rows)
      household_goal_breakdown: {
        Args: {
          p_goal_id: string;
        };
        Returns: {
          user_id: string;
          email: string;
          contributed: number;
        }[];
      };
      // Story 13.10 / 13.8: date-bounded shared-category totals (private excluded; sums only)
      household_category_period_totals: {
        Args: {
          p_household_id: string;
          p_start: string;
          p_end: string;
        };
        Returns: {
          category_id: string;
          category_name: StoredCategoryName;
          visibility_level: VisibilityLevel;
          total: number;
          currency: string;
          pending_count: number;
        }[];
      };
      // Story 13.11: membership-gated member roster (for the admin management UI)
      household_members_list: {
        Args: {
          p_household_id: string;
        };
        Returns: {
          user_id: string;
          email: string;
          role: HouseholdRole;
          joined_at: string;
        }[];
      };
    };
    Enums: {
      transaction_type: TransactionType;
      insight_type: InsightType;
      subscription_status: SubscriptionStatus;
      subscription_frequency: SubscriptionFrequency;
      household_role: HouseholdRole;
      invitation_status: InvitationStatus;
      visibility_level: VisibilityLevel;
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
}

// ============================================================================
// HELPER TYPES
// ============================================================================

// Type helpers for easier usage
export type Category = Database['public']['Tables']['categories']['Row'];
export type CategoryInsert = Database['public']['Tables']['categories']['Insert'];
export type CategoryUpdate = Database['public']['Tables']['categories']['Update'];

export type Transaction = Database['public']['Tables']['transactions']['Row'];
export type TransactionInsert = Database['public']['Tables']['transactions']['Insert'];
export type TransactionUpdate = Database['public']['Tables']['transactions']['Update'];

export type Insight = Database['public']['Tables']['insights']['Row'];
export type InsightInsert = Database['public']['Tables']['insights']['Insert'];
export type InsightUpdate = Database['public']['Tables']['insights']['Update'];

export type UserFeatureState = Database['public']['Tables']['user_feature_state']['Row'];
export type UserFeatureStateInsert = Database['public']['Tables']['user_feature_state']['Insert'];
export type UserFeatureStateUpdate = Database['public']['Tables']['user_feature_state']['Update'];

export type UserSession = Database['public']['Tables']['user_sessions']['Row'];
export type UserSessionInsert = Database['public']['Tables']['user_sessions']['Insert'];
export type UserSessionUpdate = Database['public']['Tables']['user_sessions']['Update'];

export type DetectedSubscription = Database['public']['Tables']['detected_subscriptions']['Row'];
export type DetectedSubscriptionInsert =
  Database['public']['Tables']['detected_subscriptions']['Insert'];
export type DetectedSubscriptionUpdate =
  Database['public']['Tables']['detected_subscriptions']['Update'];

// Story 13.1: Household Collaboration
export type Household = Database['public']['Tables']['households']['Row'];
export type HouseholdInsert = Database['public']['Tables']['households']['Insert'];
export type HouseholdUpdate = Database['public']['Tables']['households']['Update'];

export type HouseholdMember = Database['public']['Tables']['household_members']['Row'];
export type HouseholdMemberInsert = Database['public']['Tables']['household_members']['Insert'];
export type HouseholdMemberUpdate = Database['public']['Tables']['household_members']['Update'];

/** A household plus the requesting user's role + their chosen transparency preset. */
export type HouseholdWithRole = Household & {
  role: HouseholdRole;
  preset?: HouseholdPreset | null;
};

// Story 13.2: Household invitations
export type HouseholdInvitation = Database['public']['Tables']['household_invitations']['Row'];
export type HouseholdInvitationInsert =
  Database['public']['Tables']['household_invitations']['Insert'];
export type HouseholdInvitationUpdate =
  Database['public']['Tables']['household_invitations']['Update'];

/** An invitation enriched for display: expiry computed, optional shareable accept link. */
export type HouseholdInvitationWithState = HouseholdInvitation & {
  isExpired: boolean;
  acceptLink?: string;
};

/** A pending invitation addressed to the current user (for the in-app accept banner). */
export interface MyInvitation {
  id: string;
  token: string;
  /** Null when its name could not be read. */
  householdName: string | null;
}

// Story 13.4: aggregate result from household_category_totals() (sums, never rows)
export interface HouseholdCategoryTotal {
  category_id: string;
  category_name: StoredCategoryName;
  category_key?: SystemCategoryKey | null;
  visibility_level: VisibilityLevel;
  total: number;
  /** The currency of `total`: the household owner's base currency. */
  currency: string;
  /** Amounts with no household amount yet, not in `total` (T10). */
  pending_count: number;
  /** False when another member shares it. */
  isOwn?: boolean;
}

// Story 13.6: Personal allowance (private budget within a household)
export type PersonalAllowance = Database['public']['Tables']['personal_allowances']['Row'];
export type PersonalAllowanceInsert = Database['public']['Tables']['personal_allowances']['Insert'];
export type PersonalAllowanceUpdate = Database['public']['Tables']['personal_allowances']['Update'];

/** Allowance plus the current-period spend and remaining balance (owner-only view). */
export interface AllowanceStatus {
  allowance: PersonalAllowance | null;
  /** Sum of the current month's expense transactions tagged to the allowance. */
  spent: number;
  /** monthly_amount - spent, or null when no allowance is configured. */
  remaining: number | null;
  /** Allowance expenses with no stored amount in its currency yet, not in `spent` (T10). */
  pendingCount: number;
}

// Story 13.7: Income-proportional contribution splits
/** Raw row returned by the household_contributions() RPC (sums, never rows). */
export interface HouseholdContributionRow {
  user_id: string;
  email: string;
  contribution_percentage: number | null;
  contributed: number;
  /** The currency of `contributed`: the household owner's base currency. */
  currency: string;
  /** Amounts with no household amount yet, not in `contributed` (T10). */
  pending_count: number;
}

/** A member's computed split: fair share of the shared pot + contribution progress. */
export interface ContributionSplit {
  user_id: string;
  email: string;
  percentage: number | null;
  contributed: number;
  /** Normalized share of the total shared pot derived from percentages. */
  fairShare: number;
  /** contributed / fairShare (0 when fairShare is 0); not clamped. */
  progress: number;
  /** True for the requesting user's own row. */
  isSelf: boolean;
}

export interface ContributionSummary {
  /** Total shared-expense pot (Σ contributed across members). */
  total: number;
  splits: ContributionSplit[];
  /** The currency of every amount here: the household owner's base currency. */
  baseCurrency: string;
  /** Amounts not converted yet, in no figure here (T10). */
  pendingCount: number;
}

// Story 13.9: Shared household savings goals
/** A goal that belongs to a household (shared). */
export type HouseholdGoal = Goal & { household_id: string };

/** Per-member contributed total to a shared goal (from household_goal_breakdown RPC). */
export interface GoalMemberBreakdown {
  user_id: string;
  email: string;
  contributed: number;
}

/** A shared goal plus its per-member breakdown for display. */
export interface HouseholdGoalWithBreakdown {
  goal: HouseholdGoal;
  breakdown: GoalMemberBreakdown[];
}

/** Input for creating a shared household goal. */
export interface CreateHouseholdGoalInput {
  name: string;
  target_amount: number;
  deadline?: string | null;
}

// Story 13.11: Member removal & access revocation
/** A household member roster entry (from household_members_list), enriched with isSelf. */
export interface HouseholdMemberListEntry {
  user_id: string;
  email: string;
  role: HouseholdRole;
  joined_at: string;
  /** True for the requesting user's own row (can't be removed via the UI). */
  isSelf: boolean;
}

// Story 14.1: Values-based spending plan
export type SpendingValue = Database['public']['Tables']['user_values']['Row'];
export type ValueCategory = Database['public']['Tables']['value_categories']['Row'];

/** A value plus the ids of the categories mapped to it. */
export interface ValueWithCategories {
  id: string;
  name: string;
  priority: number;
  category_ids: string[];
}

export interface CreateValueInput {
  name: string;
  categoryIds?: string[];
}

export interface UpdateValueInput {
  name?: string;
  priority?: number;
}

// Story 14.2: Values-context spending view
/** One value's spend in the context of the user's plan (current month). */
export interface ValueSpendRow {
  id: string;
  name: string;
  /** 1-based priority rank (1 = highest priority). */
  rank: number;
  amount: number;
  /** Share of overall (deduped) monthly spend, 0-100. */
  percentage: number;
  trendDirection: 'up' | 'down' | 'flat';
  /** Rounded absolute % change vs the previous month (0 when no meaningful baseline). */
  trendPct: number;
  /** Low priority but a large share of spend — a gentle nudge, not an alarm. */
  misaligned: boolean;
}

export interface ValuesSpendingView {
  hasPlan: boolean;
  /** Total monthly expense across all categories (deduped denominator). */
  totalSpend: number;
  values: ValueSpendRow[];
  /** Spend in categories not mapped to any value. */
  unassigned: { amount: number; percentage: number };
}

/** GET /api/values/spending: the view, and what its amounts are in. */
export interface ValuesSpendingResponse {
  data: ValuesSpendingView;
  /** Currencies step 6: the currency every amount here is in. */
  baseCurrency: string;
  /** Expenses with no stored amount in it yet, in none of the amounts (T10). */
  pendingCount: number;
}

// Story 13.10: Household-level AI insights
/**
 * Per-category aggregate total for a date window, exactly as
 * household_category_period_totals gives it: no marker and no owner.
 */
export interface HouseholdPeriodTotal {
  category_id: string;
  category_name: StoredCategoryName;
  total: number;
  currency: string;
  /** Amounts with no household amount yet, not in `total`. */
  pending_count: number;
}

/** A generated household insight (computed on-demand; not persisted). */
export interface HouseholdInsight {
  type: 'household_category_change' | 'household_spend_change';
  /** Facts only: householdInsightText.ts writes the sentences. */
  metadata: {
    category_id?: string;
    category_name?: StoredCategoryName;
    category_key?: SystemCategoryKey | null;
    /** False when another member shares it; unknown when the category was not found. */
    isOwn?: boolean;
    current_amount?: number;
    previous_amount?: number;
    /** The currency of both amounts: the household owner's base currency. */
    currency?: string;
    percent_change?: number;
  };
}

// ============================================================================
// HEATMAP TYPES (Story 11.3)
// ============================================================================

/** A single day's aggregated spending data for the heatmap */
export interface DailySpendingEntry {
  /** Date in YYYY-MM-DD format */
  date: string;
  /** Total expense amount for the day, rounded to 2 decimal places */
  total: number;
  /** Number of expense transactions on the day */
  count: number;
}

/** API response shape from GET /api/heatmap */
export interface HeatmapResponse {
  data: DailySpendingEntry[];
  year: number;
  /** Month number (1-12) */
  month: number;
  /** True if user has 7+ distinct days with expense transactions */
  hasEnoughData: boolean;
  /** Currencies step 6: the currency every amount here is in. */
  baseCurrency: string;
  /** Expenses with no stored amount in it yet, in none of the amounts (T10). */
  pendingCount: number;
}

/** Heatmap color intensity level: 0 = no spending, 4 = highest spending */
export type IntensityLevel = 0 | 1 | 2 | 3 | 4;

// ============================================================================
// PROJECTIONS TYPES (Story 11.4)
// ============================================================================

/** A single category's annualized spending projection */
export interface CategoryProjection {
  category_id: string;
  /** Null: the expenses whose category the person cannot read (noCategory.ts). */
  category_name: StoredCategoryName | null;
  category_key?: SystemCategoryKey | null;
  /** False when another member shares it. */
  isOwn?: boolean;
  category_color: string;
  /** Average monthly spend over analysis window, rounded to 2dp */
  monthly_avg: number;
  /** monthly_avg × 12, rounded to 2dp */
  annual_projection: number;
  /** Total transactions in analysis period */
  transaction_count: number;
  /** True if category matches a detected active/unused subscription */
  is_recurring: boolean;
  /** 'new' = no prior period data */
  trend: 'up' | 'down' | 'stable' | 'new';
  /** % change vs prior period (null if 'new' or prior unavailable) */
  trend_percentage: number | null;
}

/** API response shape from GET /api/dashboard/annualized-projections */
export interface ProjectionsResponse {
  projections: CategoryProjection[];
  /** true when ≥1 complete past month of expense transactions */
  hasEnoughData: boolean;
  /** Number of complete months used (1-3) */
  months_analyzed: number;
  /** Currencies step 6: the currency every amount here is in. */
  baseCurrency: string;
  /** Expenses with no stored amount in it yet, in none of the amounts (T10). */
  pendingCount: number;
}

// ============================================================================
// FORECAST TYPES (Story 12.2)
// ============================================================================

/** End-of-month spending forecast for a single category */
export interface CategoryForecast {
  category_id: string;
  /** Null: the expenses whose category the person cannot read (noCategory.ts). */
  category_name: StoredCategoryName | null;
  category_key?: SystemCategoryKey | null;
  /** False when another member shares it. */
  isOwn?: boolean;
  category_color: string;
  /** Current month expense total to date */
  spent_so_far: number;
  /** The forecast for the month's end (method C4, forecastEngine.ts); null = none */
  projected_eom: number | null;
  /** Why there is no forecast: an amount waits for conversion, or it is before the 5th for a
   *  category with little history. Null when there is one. Optional: a response cached by an
   *  older build has neither field. */
  no_forecast_reason?: 'pending_conversion' | 'too_early' | null;
  /** An amount this month waits for conversion: spent_so_far is only the converted part, so
   *  it is not shown (optional: older cached responses) */
  spent_waiting?: boolean;
  /** The expected spending usually comes after today (F5 is true for the row); optional */
  usually_later?: boolean;
  /** A bill not paid yet, past its usual day, within its week of grace; optional */
  usually_paid_by_now?: boolean;
  /** 3-month rolling average monthly spend (0 if no history) */
  historical_avg: number;
  /** An explicit budget already exceeded by what was spent. Only a budget the person set: an
   *  average is not a limit, so it never reads as exceeded (optional: older cached responses) */
  is_exceeded?: boolean;
  /** true when not exceeded and projected_eom > resolved budget > 0 (ADR-025) */
  is_at_risk: boolean;
  /** Days from 1st of month to today (inclusive) */
  days_elapsed: number;
  /** Total calendar days in current month */
  days_in_month: number;
  /** Resolved budget the at-risk check compared against (ADR-025) */
  budget_amount: number;
  /** Whether budget_amount is a user-set limit or the historical-average fallback */
  budget_source: 'explicit' | 'historical_average';
}

/** API response shape from GET /api/dashboard/budget-forecast */
export interface ForecastResponse {
  forecasts: CategoryForecast[];
  /** false when user has no current-month expense transactions */
  hasCurrentMonthData: boolean;
  /** The currency of every amount here. */
  baseCurrency: string;
  /** Amounts not converted yet that the figures miss (T10). */
  pendingCount: number;
  /** ISO date string of when the forecast was computed */
  generated_at: string;
}

// ============================================================================
// CATEGORY BUDGET TYPES (ADR-025)
// ============================================================================

/** Row in the category_budgets table (migration 032) */
export interface CategoryBudget {
  id: string;
  user_id: string;
  household_id: string | null;
  category_id: string;
  period: 'monthly';
  limit_amount: number;
  created_at: string;
  updated_at: string;
}

/** One budgeted category with current-month usage, from GET /api/budgets */
export interface BudgetSummary {
  id: string;
  category_id: string;
  category_name: StoredCategoryName;
  category_key?: SystemCategoryKey | null;
  category_color: string;
  limit_amount: number;
  /** Current-month expense total for the category */
  spent: number;
  /** limit_amount - spent (negative when over) */
  remaining: number;
  /** spent / limit_amount * 100, rounded to 1dp (100+ when over; 0 limit + spend = 999) */
  pct_used: number;
  status: 'ok' | 'warning' | 'over';
}

/** API response shape from GET /api/budgets */
export interface BudgetsResponse {
  budgets: BudgetSummary[];
  month: string; // YYYY-MM
  /** Currencies step 6: the currency every amount here is in. */
  baseCurrency: string;
  /** Amounts with no stored value in it yet, in none of the figures (T10). */
  pendingCount: number;
}

// ============================================================================
// WISHLIST TYPES (Story 14.3 / FR15)
// ============================================================================

export type WishlistStatus = 'active' | 'purchased' | 'removed';

/** Row in the wishlist_items table (migration 033) */
export interface WishlistItem {
  id: string;
  user_id: string;
  category_id: string | null;
  name: string;
  price: number;
  status: WishlistStatus;
  created_at: string;
  updated_at: string;
}

/** Computed at read time by wishlistImpactEngine — never persisted */
export interface WishlistItemImpact {
  /**
   * Current month income − expenses − price. Null when month totals were
   * unavailable (honest "unknown" beats a fabricated −price) and for
   * non-active items (a purchase already made is no longer hypothetical).
   */
  month_balance_after: number | null;
  /** Explicit category budget impact; null when no budget or no category linked */
  category_budget: {
    category_name: StoredCategoryName;
    category_key?: SystemCategoryKey | null;
    limit_amount: number;
    /** limit − spent − price (negative = purchase exceeds the budget) */
    remaining_after: number;
    exceeds_budget: boolean;
  } | null;
  /** Delay to the nearest-deadline unmet goal; null when no such goal */
  goal_delay: {
    goal_name: string;
    /** Capped at WISHLIST_MAX_DELAY_DAYS; see `exceeds_cap`. */
    delay_days: number;
    /**
     * True when the true delay is beyond the cap. A goal a euro short with a
     * distant deadline produces arithmetically correct but useless figures
     * ("30,142 days"), so the UI says "more than 2 years" instead.
     */
    exceeds_cap: boolean;
  } | null;
  /** Highest-priority value mapped to the linked category; null without plan/category */
  aligned_value: string | null;
}

/** Wishlist item enriched with its computed impact, from GET /api/wishlist */
export interface WishlistItemWithImpact extends WishlistItem {
  category_name: StoredCategoryName | null;
  category_key?: SystemCategoryKey | null;
  impact: WishlistItemImpact;
}

/** API response shape from GET /api/wishlist */
export interface WishlistResponse {
  items: WishlistItemWithImpact[];
  /** Currencies step 6: the currency every amount here is in. */
  baseCurrency: string;
  /** Amounts with no stored value in it yet, in none of the figures (T10). */
  pendingCount: number;
}

// ============================================================================
// GAMIFICATION TYPES (Story 15.1 / FR28, ADR-012)
// ============================================================================

/** A user's streak state (row in the streaks table, minus ids/timestamps) */
export interface StreakState {
  current_streak: number;
  longest_streak: number;
  weekly_streak: number;
  /** YYYY-MM-DD of the last counted log day, or null before the first log */
  last_log_date: string | null;
  /** ISO year-week key of the last counted log, e.g. '2026-W27' */
  last_log_week: string | null;
  /** YYYY-MM-DD the weekly freeze was last consumed on, or null */
  freeze_used_on: string | null;
}

/** What happened when a log day was applied to the streak */
export type StreakEvent = 'started' | 'extended' | 'same_day' | 'frozen' | 'reset';

/** Result of advancing the streak state machine by one log day */
export interface StreakAdvanceResult {
  state: StreakState;
  event: StreakEvent;
  /**
   * Story 15.4 (additive, set by streakService only): the row's state BEFORE
   * this advance — the comeback snapshot when the user's first action after
   * an absence is a log (the advance destroys the stale row otherwise).
   * null before the first-ever log.
   */
  previous?: StreakState | null;
}

/** API response shape from GET /api/streaks */
export interface StreakResponse {
  streak: StreakState | null;
}

/** Budget Score factor identifiers (Story 15.2 / FR29) */
export type ScoreFactorKey = 'adherence' | 'consistency' | 'goals';

/** How a factor is contributing: scored factors are helping/hurting/neutral; unscored = inputs don't exist yet */
export type ScoreFactorStatus = 'helping' | 'hurting' | 'neutral' | 'unscored';

/** One factor of the Budget Score breakdown */
export interface ScoreFactor {
  key: ScoreFactorKey;
  /** Points earned (0..max); 0 for unscored factors */
  earned: number;
  /** Factor weight (adherence 50 / consistency 30 / goals 20) */
  max: number;
  status: ScoreFactorStatus;
}

/** Budget Score level tier (bands: 0-24/25-49/50-74/75-89/90-100) */
export type BudgetScoreLevel = 'beginner' | 'building' | 'steady' | 'strong' | 'master';

/** The computed Budget Score (0-100), its tier, and the factor breakdown */
export interface BudgetScore {
  score: number;
  level: BudgetScoreLevel;
  factors: ScoreFactor[];
}

/** API response shape from GET /api/gamification/score */
export interface BudgetScoreResponse {
  hasData: boolean;
  budgetScore: BudgetScore | null;
  /** Amounts not converted yet that the budget factor misses (T10). */
  pendingCount: number;
  /** Story 15.3: achievement keys newly unlocked by this evaluation (enrichment) */
  newlyUnlocked?: AchievementKey[];
}

/** Achievement identifiers (Story 15.3 / FR30) — definitions live in the code catalog */
export type AchievementKey =
  | 'first_transaction'
  | 'ten_transactions'
  | 'hundred_transactions'
  | 'week_streak'
  | 'month_streak'
  | 'first_budget'
  | 'first_goal'
  | 'goal_reached'
  | 'score_steady'
  | 'score_master'
  | 'comeback';

/** Comeback challenge lifecycle (Story 15.4 / FR31) */
export type ComebackStatus = 'active' | 'completed' | 'dismissed' | 'expired';

/** A comeback challenge row (037) — progress is DERIVED, never stored */
export interface ComebackChallenge {
  id: string;
  /** ISO timestamp the challenge was offered */
  started_at: string;
  /** ISO timestamp the week window closes */
  expires_at: string;
  /** Transactions to log within the window */
  target_count: number;
  /** The broken streak captured at challenge creation (restore source) */
  previous_streak: number;
  status: ComebackStatus;
  completed_at: string | null;
}

/** API response shape from GET /api/comeback */
export interface ComebackResponse {
  challenge: ComebackChallenge | null;
  /** Transactions logged since started_at (server-derived) */
  loggedCount: number;
}

/** Story 15.4: completion payload riding the tx POST envelope (one-shot, uncached) */
export interface ComebackCompletion {
  completed: true;
  restoredStreak: number;
}

/** Story 15.7: GET /api/feature-disclosure response (state, re-derivable) */
export interface DisclosureResponse {
  transactionsCount: number;
  daysActive: number;
  /** Features currently available to the user */
  unlocked: string[];
  /** Unlocked features not yet introduced (surfaced once each) */
  pending: string[];
}

/** An unlock row from the user_achievements table (036) */
export interface UserAchievement {
  achievement_key: AchievementKey;
  /** ISO timestamp of the unlock */
  unlocked_at: string;
}

/** API response shape from GET /api/achievements */
export interface AchievementsResponse {
  achievements: UserAchievement[];
}

// ============================================================================
// WHAT-IF SIMULATION TYPES (Story 14.4 / FR16)
// ============================================================================

/** A category eligible for slider adjustment (positive 3-month average spend) */
export interface WhatIfCategory {
  category_id: string;
  name: StoredCategoryName;
  system_key?: SystemCategoryKey | null;
  /** False when another member shares it. */
  isOwn?: boolean;
  color: string;
  /** 3-month average monthly expense (preferred currency, rounded 2dp) */
  avg_monthly: number;
}

/** An active detected subscription offered for cancel-simulation */
export interface WhatIfSubscription {
  id: string;
  name: string;
  /** Recurring charge normalized to a monthly amount (rounded 2dp) */
  monthly_amount: number;
}

/** Static simulation context from GET /api/what-if (all math runs client-side) */
export interface WhatIfContextResponse {
  /** false when the user has no positive-average expense categories */
  hasData: boolean;
  categories: WhatIfCategory[];
  subscriptions: WhatIfSubscription[];
  /** Nearest unmet future-deadline goal in the base currency, or null */
  goal: {
    name: string;
    target_amount: number;
    current_amount: number;
    deadline: string; // YYYY-MM-DD
  } | null;
  /** Currencies step 6: the currency every amount here is in. */
  baseCurrency: string;
  /** Amounts with no stored value in it yet, in none of the figures (T10). */
  pendingCount: number;
}

/** Result of a what-if projection (whatIfEngine) — exploratory only, never persisted */
export interface WhatIfProjection {
  monthly_savings: number;
  annual_savings: number;
  /** Null when no goal, zero savings, met target, or past deadline */
  goal_impact: {
    goal_name: string;
    days_earlier: number;
    /** days_earlier / 30.44, rounded to 1dp */
    months_earlier: number;
  } | null;
}

// ============================================================================
// RECOVERY PLAN TYPES (Story 12.4 / FR4)
// ============================================================================

export type RecoveryPlanStatus = 'active' | 'completed' | 'abandoned';

/** A single category's recovery target within a 30-day plan */
export interface RecoveryTarget {
  category_id: string;
  category_name: StoredCategoryName;
  category_key?: SystemCategoryKey | null;
  /** False when another member shares it. */
  isOwn?: boolean;
  category_color: string;
  /** 3-month average monthly spend (the overspend threshold / budget proxy) */
  historical_avg: number;
  /** Leanest historical month — the realistic floor used as the target */
  historical_min: number;
  /** Monthly recovery target (= historical_min), rounded 2dp */
  monthly_target: number;
  /** monthly_target / (30/7), rounded 2dp */
  weekly_target: number;
  /** monthly_target / 30, rounded 2dp */
  daily_target: number;
  /** Spend in this category since plan start — filled at read time (0 at generation) */
  current_spend: number;
}

/** A persisted 30-day recovery plan */
export interface RecoveryPlan {
  id: string;
  user_id: string;
  start_date: string; // YYYY-MM-DD
  end_date: string; // YYYY-MM-DD (start + 30 days)
  status: RecoveryPlanStatus;
  targets: RecoveryTarget[];
  /** Left out because an amount in their last three months was not converted yet. */
  left_out_category_ids: string[];
  created_at: string;
  updated_at: string;
}

/** A recovery target augmented with computed progress */
export type RecoveryTargetProgress = RecoveryTarget & {
  /** current_spend <= pro-rated target for days elapsed */
  on_track: boolean;
  /** current_spend / monthly_target * 100, rounded */
  pct_of_target: number;
};

/** An active plan plus computed progress for display */
export interface RecoveryPlanProgress {
  plan: RecoveryPlan;
  days_elapsed: number;
  days_remaining: number;
  categories: RecoveryTargetProgress[];
  /** The currency of every amount in `categories`. */
  baseCurrency: string;
  /** Amounts in the plan's categories with no stored value yet, not in the spending (T10). */
  pendingCount: number;
  /** Categories with no target until their amounts are converted. */
  leftOutCount: number;
}

/** API response shape from GET /api/recovery-plan */
export interface RecoveryPlanResponse {
  /** Active plan with progress, or null when none active */
  plan: RecoveryPlanProgress | null;
  /** true when the user has overspent categories and a plan can be generated */
  canGenerate: boolean;
}

// ============================================================================
// SEASONAL AWARENESS TYPES (Story 12.5 / FR6)
// ============================================================================

/** A single upcoming month in the seasonal outlook timeline */
export interface SeasonalMonth {
  month: string; // 'YYYY-MM' upcoming month
  month_label: string; // 'YYYY-MM' (UI localizes the display)
  month_index: number; // 1-12 calendar month
  /** Predicted spend from the same month-of-year in history (0 if none) */
  predicted_amount: number;
  /** predicted_amount >= baseline_monthly * 1.25 */
  is_seasonal_high: boolean;
  /** 'YYYY-MM' the prediction was drawn from, or null */
  historical_basis: string | null;
}

/** API response shape from GET /api/dashboard/seasonal */
export interface SeasonalAwarenessResponse {
  /** Next 6 months of predicted spend */
  timeline: SeasonalMonth[];
  /** Average monthly expense across analyzed history, rounded 2dp */
  baseline_monthly: number;
  /** Distinct historical months analyzed */
  months_analyzed: number;
  /** true when >= 6 distinct months of history */
  hasEnoughData: boolean;
  /** Currencies step 6: the currency every amount here is in. */
  baseCurrency: string;
  /** Expenses with no stored amount in it yet, in none of the amounts (T10). */
  pendingCount: number;
  /** ISO timestamp of when the analysis ran */
  generated_at: string;
}

// ============================================================================
// RE-ENGAGEMENT TYPES (Story 12.6 / FR8)
// ============================================================================

export interface ReengagementGoalSummary {
  id: string;
  name: string;
  current_amount: number;
  target_amount: number;
  pct: number; // 0-100, rounded
}

export interface ReengagementSummary {
  /** Days since the user's last logging activity */
  lapsed_days: number;
  last_active_date: string; // YYYY-MM-DD
  /** Baseline monthly spend from history, 2dp */
  typical_monthly_spend: number;
  active_subscription_count: number;
  /** Active subscriptions normalized to a monthly total, 2dp */
  active_subscription_monthly_total: number;
  goals: ReengagementGoalSummary[];
  /** Coaching-tone, rule-based next step */
  recommended_action: string;
  /** Currencies step 6: the currency both amounts are in. */
  baseCurrency: string;
  /** Expenses and subscriptions with no amount in it yet, in neither figure (T10). */
  pendingCount: number;
}

/** API response shape from GET /api/reengagement */
export interface ReengagementResponse {
  /** null when the user is active, brand-new, or has dismissed this lapse */
  summary: ReengagementSummary | null;
}

// ============================================================================
// ENGAGEMENT ANALYTICS TYPES (Story 12.8)
// ============================================================================

export type AnalyticsRange = 7 | 30 | 90;

export interface InsightEngagementPoint {
  insight_type: string;
  views: number;
  dismissals: number;
}

export interface ExportUsage {
  csv_count: number;
  pdf_count: number;
  csv_total_transactions: number;
  pdf_total_pages: number;
}

export interface PwaInstallsByPlatform {
  platform: string;
  count: number;
}

export interface WauPoint {
  week_start: string; // 'YYYY-MM-DD' (Monday)
  active_users: number;
}

export interface AnalyticsDashboardData {
  range_days: number;
  insight_engagement: InsightEngagementPoint[];
  export_usage: ExportUsage;
  pwa_installs_by_platform: PwaInstallsByPlatform[];
  pwa_installs_total: number;
  wau_trend: WauPoint[];
  total_events: number;
  generated_at: string;
}

export interface AnalyticsDashboardResponse {
  data: AnalyticsDashboardData;
}

// ============================================================================
// NUDGE TYPES (Story 12.3)
// ============================================================================

export type NudgeSeverity = 'approaching' | 'exceeded';

export interface NudgePayload {
  categoryId: string;
  categoryName: StoredCategoryName;
  categoryKey?: SystemCategoryKey | null;
  severity: NudgeSeverity;
  /** Current month total AFTER the triggering transaction */
  currentMonthTotal: number;
  /** 3-month historical average monthly spend for this category */
  historicalAvg: number;
  /** Percentage of historical avg (e.g., 85 means 85%) */
  pctOfAvg: number;
  /** What historicalAvg really is: the person's own budget, or their usual spend. */
  budgetSource: 'explicit' | 'historical_average';
  /** Name of affected goal if one exists, otherwise null */
  affectedGoalName: string | null;
  /** The currency the amounts are shown in. */
  currency: string;
  /** This month's amounts in the category not converted yet, not in the total (T10). */
  pendingCount: number;
}

export interface PushSubscriptionRecord {
  id: string;
  user_id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  created_at: string;
}

// Insight metadata type (extend as needed)
// ============================================================================
// GOAL TYPES (Story 11.5)
// ============================================================================

/** A savings goal row from the goals table */
export interface Goal {
  id: string;
  user_id: string;
  name: string;
  /** Target savings amount (> 0) */
  target_amount: number;
  /** Accumulated saved amount from contributions (>= 0) */
  current_amount: number;
  /** Optional target date in YYYY-MM-DD format, or null */
  deadline: string | null;
  /** Milestone thresholds (25, 50, 75, 100) that have been celebrated. Prevents re-triggering. */
  milestones_celebrated: number[];
  /** Story 13.9: set => shared household goal (visible to members); null => personal. */
  household_id?: string | null;
  /**
   * Fixed at creation: the creator's base currency. Never null: goals.currency
   * is NOT NULL and a trigger sets it on every insert (migration 20261217100000),
   * so no code needs a fallback. target_amount and current_amount are in it.
   */
  currency: string;
  created_at: string;
  updated_at: string;
}

/** A single contribution to a savings goal */
export interface GoalContribution {
  id: string;
  goal_id: string;
  user_id: string;
  /** Contribution amount (> 0) */
  amount: number;
  /** Optional note describing the contribution */
  note: string | null;
  created_at: string;
}

/** Input for creating a new goal */
export interface CreateGoalInput {
  name: string;
  target_amount: number;
  /** Optional deadline (YYYY-MM-DD), null = no deadline */
  deadline?: string | null;
}

/** Input for updating an existing goal */
export interface UpdateGoalInput {
  name?: string;
  target_amount?: number;
  /** Pass null to remove deadline */
  deadline?: string | null;
}

/** Input for adding a contribution to a goal */
export interface AddContributionInput {
  /** Amount to add (> 0) */
  amount: number;
  /** Optional note */
  note?: string | null;
}

/** API response shape from GET /api/goals */
export interface GoalsListResponse {
  goals: Goal[];
}

export interface InsightMetadata {
  /** What every amount here is in. Missing on insights from before 2026-12: see insightCurrency. */
  currency?: string;
  category_id?: string;
  category_name?: StoredCategoryName;
  category_key?: SystemCategoryKey | null;
  current_amount?: number;
  previous_amount?: number;
  percent_change?: number;
  transaction_count_current?: number;
  transaction_count_previous?: number;
  current_month?: string;
  previous_month?: string;
  three_month_average?: number;
  recommended_budget?: number;
  calculation_explanation?: string;
  months_analyzed?: string[];
  transaction_amount?: number;
  transaction_date?: string;
  transaction_id?: string;
  category_average?: number;
  standard_deviation?: number;
  std_devs_from_mean?: number;
  budget_amount?: number;
  actual_spending?: number;
  savings_amount?: number;
  percent_under_budget?: number;
  // Pattern detection fields (Story 12.1)
  two_month_average?: number;
  percent_above_baseline?: number;
  [key: string]: Json | StoredCategoryName | undefined;
}

// ============================================================================
// WEEKLY DIGEST — Story 11.7
// ============================================================================

export interface DigestTopCategory {
  category_id: string;
  /** Null: the expenses whose category the person cannot read (noCategory.ts). */
  name: StoredCategoryName | null;
  system_key?: SystemCategoryKey | null;
  color: string;
  total: number;
}

export interface WeeklyDigest {
  id: string;
  user_id: string;
  week_start: string; // ISO date 'YYYY-MM-DD' (Monday)
  week_end: string; // ISO date 'YYYY-MM-DD' (Sunday)
  total_spending: number;
  previous_week_spending: number;
  spending_change_pct: number; // negative = decrease, positive = increase
  top_categories: DigestTopCategory[];
  actionable_highlight: string;
  currency: string;
  generated_at: string;
}
