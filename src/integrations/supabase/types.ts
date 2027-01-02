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
    PostgrestVersion: "13.0.5"
  }
  public: {
    Tables: {
      access_keys: {
        Row: {
          created_at: string | null
          current_uses: number | null
          expires_at: string | null
          id: string
          is_active: boolean | null
          key: string
          last_used_at: string | null
          max_uses: number | null
          profile_id: string | null
          user_id: string | null
        }
        Insert: {
          created_at?: string | null
          current_uses?: number | null
          expires_at?: string | null
          id?: string
          is_active?: boolean | null
          key: string
          last_used_at?: string | null
          max_uses?: number | null
          profile_id?: string | null
          user_id?: string | null
        }
        Update: {
          created_at?: string | null
          current_uses?: number | null
          expires_at?: string | null
          id?: string
          is_active?: boolean | null
          key?: string
          last_used_at?: string | null
          max_uses?: number | null
          profile_id?: string | null
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "access_keys_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      adhesions: {
        Row: {
          commentaires: string | null
          created_at: string
          date_debut: string
          date_fin: string
          id: string
          montant: number | null
          status: Database["public"]["Enums"]["adhesion_status"]
          type_adhesion: string
          updated_at: string
          user_id: string
        }
        Insert: {
          commentaires?: string | null
          created_at?: string
          date_debut?: string
          date_fin?: string
          id?: string
          montant?: number | null
          status?: Database["public"]["Enums"]["adhesion_status"]
          type_adhesion?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          commentaires?: string | null
          created_at?: string
          date_debut?: string
          date_fin?: string
          id?: string
          montant?: number | null
          status?: Database["public"]["Enums"]["adhesion_status"]
          type_adhesion?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "adhesions_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      admin_role_permissions: {
        Row: {
          can_edit: boolean
          can_view: boolean
          id: string
          role: string
          section: string
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          can_edit?: boolean
          can_view?: boolean
          id?: string
          role: string
          section: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          can_edit?: boolean
          can_view?: boolean
          id?: string
          role?: string
          section?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      admin_user_permissions: {
        Row: {
          can_edit: boolean
          can_view: boolean
          id: string
          section: string
          updated_at: string
          updated_by: string | null
          user_id: string
        }
        Insert: {
          can_edit?: boolean
          can_view?: boolean
          id?: string
          section: string
          updated_at?: string
          updated_by?: string | null
          user_id: string
        }
        Update: {
          can_edit?: boolean
          can_view?: boolean
          id?: string
          section?: string
          updated_at?: string
          updated_by?: string | null
          user_id?: string
        }
        Relationships: []
      }
      app_config: {
        Row: {
          created_at: string | null
          description: string | null
          key: string
          updated_at: string | null
          value: string
        }
        Insert: {
          created_at?: string | null
          description?: string | null
          key: string
          updated_at?: string | null
          value: string
        }
        Update: {
          created_at?: string | null
          description?: string | null
          key?: string
          updated_at?: string | null
          value?: string
        }
        Relationships: []
      }
      article_notifications: {
        Row: {
          article_id: string
          id: string
          notification_type: string
          sent_at: string
          user_id: string
        }
        Insert: {
          article_id: string
          id?: string
          notification_type?: string
          sent_at?: string
          user_id: string
        }
        Update: {
          article_id?: string
          id?: string
          notification_type?: string
          sent_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "article_notifications_article_id_fkey"
            columns: ["article_id"]
            isOneToOne: false
            referencedRelation: "articles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "article_notifications_article_id_fkey"
            columns: ["article_id"]
            isOneToOne: false
            referencedRelation: "news"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "article_notifications_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      avent_players: {
        Row: {
          banned: boolean
          contact_email: string | null
          created_at: string
          player_id: string
          pseudo: string
          pseudo_lower: string
          recovery_code_hash: string | null
          updated_at: string
        }
        Insert: {
          banned?: boolean
          contact_email?: string | null
          created_at?: string
          player_id: string
          pseudo: string
          recovery_code_hash?: string | null
          updated_at?: string
        }
        Update: {
          banned?: boolean
          contact_email?: string | null
          created_at?: string
          player_id?: string
          pseudo?: string
          recovery_code_hash?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      avent_progress: {
        Row: {
          correct: boolean
          day: number
          played_at: string
          player_id: string
        }
        Insert: {
          correct: boolean
          day: number
          played_at?: string
          player_id: string
        }
        Update: {
          correct?: boolean
          day?: number
          played_at?: string
          player_id?: string
        }
        Relationships: []
      }
      articles: {
        Row: {
          author_id: string | null
          category: string | null
          content: string
          created_at: string
          excerpt: string | null
          id: string
          image_url: string | null
          is_published: boolean
          published_at: string | null
          slug: string
          status: Database["public"]["Enums"]["article_status"]
          title: string
          updated_at: string
        }
        Insert: {
          author_id?: string | null
          category?: string | null
          content: string
          created_at?: string
          excerpt?: string | null
          id?: string
          image_url?: string | null
          is_published?: boolean
          published_at?: string | null
          slug: string
          status?: Database["public"]["Enums"]["article_status"]
          title: string
          updated_at?: string
        }
        Update: {
          author_id?: string | null
          category?: string | null
          content?: string
          created_at?: string
          excerpt?: string | null
          id?: string
          image_url?: string | null
          is_published?: boolean
          published_at?: string | null
          slug?: string
          status?: Database["public"]["Enums"]["article_status"]
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "articles_author_id_fkey"
            columns: ["author_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      audit_logs: {
        Row: {
          action: string
          created_at: string
          id: string
          ip_address: unknown
          new_values: Json | null
          old_values: Json | null
          record_id: string | null
          table_name: string
          user_agent: string | null
          user_id: string
        }
        Insert: {
          action: string
          created_at?: string
          id?: string
          ip_address?: unknown
          new_values?: Json | null
          old_values?: Json | null
          record_id?: string | null
          table_name: string
          user_agent?: string | null
          user_id: string
        }
        Update: {
          action?: string
          created_at?: string
          id?: string
          ip_address?: unknown
          new_values?: Json | null
          old_values?: Json | null
          record_id?: string | null
          table_name?: string
          user_agent?: string | null
          user_id?: string
        }
        Relationships: []
      }
      auth_logs: {
        Row: {
          auth_method: string | null
          created_at: string | null
          email: string | null
          error_message: string | null
          event_type: string
          id: string
          ip_address: string | null
          metadata: Json | null
          success: boolean | null
          user_agent: string | null
          user_id: string | null
        }
        Insert: {
          auth_method?: string | null
          created_at?: string | null
          email?: string | null
          error_message?: string | null
          event_type: string
          id?: string
          ip_address?: string | null
          metadata?: Json | null
          success?: boolean | null
          user_agent?: string | null
          user_id?: string | null
        }
        Update: {
          auth_method?: string | null
          created_at?: string | null
          email?: string | null
          error_message?: string | null
          event_type?: string
          id?: string
          ip_address?: string | null
          metadata?: Json | null
          success?: boolean | null
          user_agent?: string | null
          user_id?: string | null
        }
        Relationships: []
      }
      chat_sessions: {
        Row: {
          created_at: string
          id: string
          messages: Json
          theme_id: string | null
          updated_at: string
        }
        Insert: {
          created_at?: string
          id?: string
          messages?: Json
          theme_id?: string | null
          updated_at?: string
        }
        Update: {
          created_at?: string
          id?: string
          messages?: Json
          theme_id?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      contact_messages: {
        Row: {
          admin_reply: string | null
          category: string
          created_at: string
          email: string
          id: string
          message: string
          name: string
          replied_at: string | null
          status: string
          subject: string
          updated_at: string
        }
        Insert: {
          admin_reply?: string | null
          category?: string
          created_at?: string
          email: string
          id?: string
          message: string
          name: string
          replied_at?: string | null
          status?: string
          subject: string
          updated_at?: string
        }
        Update: {
          admin_reply?: string | null
          category?: string
          created_at?: string
          email?: string
          id?: string
          message?: string
          name?: string
          replied_at?: string | null
          status?: string
          subject?: string
          updated_at?: string
        }
        Relationships: []
      }
      delegation_hours: {
        Row: {
          created_at: string
          date_used: string
          description: string | null
          end_time: string | null
          hours_used: number
          id: string
          mandate_type: Database["public"]["Enums"]["mandate_type"]
          start_time: string | null
          updated_at: string
          user_id: string
        }
        Insert: {
          created_at?: string
          date_used?: string
          description?: string | null
          end_time?: string | null
          hours_used: number
          id?: string
          mandate_type: Database["public"]["Enums"]["mandate_type"]
          start_time?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          date_used?: string
          description?: string | null
          end_time?: string | null
          hours_used?: number
          id?: string
          mandate_type?: Database["public"]["Enums"]["mandate_type"]
          start_time?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      document_categories: {
        Row: {
          created_at: string
          description: string | null
          display_order: number | null
          icon: string | null
          id: string
          name: string
          updated_at: string
        }
        Insert: {
          created_at?: string
          description?: string | null
          display_order?: number | null
          icon?: string | null
          id?: string
          name: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          description?: string | null
          display_order?: number | null
          icon?: string | null
          id?: string
          name?: string
          updated_at?: string
        }
        Relationships: []
      }
      document_folders: {
        Row: {
          created_at: string
          id: string
          name: string
          user_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          name: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          name?: string
          user_id?: string
        }
        Relationships: []
      }
      documents: {
        Row: {
          archived_at: string | null
          archived_by: string | null
          category_id: string | null
          created_at: string
          description: string | null
          file_name: string
          file_path: string
          file_size: number | null
          file_type: string | null
          id: string
          is_archived: boolean
          storage_provider: string
          title: string
          updated_at: string
          uploaded_by: string | null
        }
        Insert: {
          archived_at?: string | null
          archived_by?: string | null
          category_id?: string | null
          created_at?: string
          description?: string | null
          file_name: string
          file_path: string
          file_size?: number | null
          file_type?: string | null
          id?: string
          is_archived?: boolean
          storage_provider?: string
          title: string
          updated_at?: string
          uploaded_by?: string | null
        }
        Update: {
          archived_at?: string | null
          archived_by?: string | null
          category_id?: string | null
          created_at?: string
          description?: string | null
          file_name?: string
          file_path?: string
          file_size?: number | null
          file_type?: string | null
          id?: string
          is_archived?: boolean
          storage_provider?: string
          title?: string
          updated_at?: string
          uploaded_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "documents_archived_by_fkey"
            columns: ["archived_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "documents_category_id_fkey"
            columns: ["category_id"]
            isOneToOne: false
            referencedRelation: "document_categories"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "documents_uploaded_by_fkey"
            columns: ["uploaded_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      dons: {
        Row: {
          anonyme: boolean | null
          created_at: string | null
          devise: string | null
          id: string
          message: string | null
          montant: number
          paypal_order_id: string | null
          stripe_payment_id: string | null
        }
        Insert: {
          anonyme?: boolean | null
          created_at?: string | null
          devise?: string | null
          id?: string
          message?: string | null
          montant: number
          paypal_order_id?: string | null
          stripe_payment_id?: string | null
        }
        Update: {
          anonyme?: boolean | null
          created_at?: string | null
          devise?: string | null
          id?: string
          message?: string | null
          montant?: number
          paypal_order_id?: string | null
          stripe_payment_id?: string | null
        }
        Relationships: []
      }
      election_candidates: {
        Row: {
          bio: string | null
          created_at: string
          display_order: number | null
          full_name: string
          id: string
          list_name: string | null
          photo_url: string | null
          role_title: string
          updated_at: string
        }
        Insert: {
          bio?: string | null
          created_at?: string
          display_order?: number | null
          full_name: string
          id?: string
          list_name?: string | null
          photo_url?: string | null
          role_title: string
          updated_at?: string
        }
        Update: {
          bio?: string | null
          created_at?: string
          display_order?: number | null
          full_name?: string
          id?: string
          list_name?: string | null
          photo_url?: string | null
          role_title?: string
          updated_at?: string
        }
        Relationships: []
      }
      election_documents: {
        Row: {
          description: string | null
          document_type: string | null
          file_url: string
          id: string
          list_name: string | null
          published_at: string | null
          title: string
        }
        Insert: {
          description?: string | null
          document_type?: string | null
          file_url: string
          id?: string
          list_name?: string | null
          published_at?: string | null
          title: string
        }
        Update: {
          description?: string | null
          document_type?: string | null
          file_url?: string
          id?: string
          list_name?: string | null
          published_at?: string | null
          title?: string
        }
        Relationships: []
      }
      election_events: {
        Row: {
          created_at: string
          description: string | null
          event_date: string
          event_type: string
          id: string
          title: string
          updated_at: string
        }
        Insert: {
          created_at?: string
          description?: string | null
          event_date: string
          event_type?: string
          id?: string
          title: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          description?: string | null
          event_date?: string
          event_type?: string
          id?: string
          title?: string
          updated_at?: string
        }
        Relationships: []
      }
      email_logs: {
        Row: {
          created_at: string
          email_type: string
          error_message: string | null
          id: string
          metadata: Json | null
          recipient: string | null
          status: string
          subject: string | null
        }
        Insert: {
          created_at?: string
          email_type: string
          error_message?: string | null
          id?: string
          metadata?: Json | null
          recipient?: string | null
          status?: string
          subject?: string | null
        }
        Update: {
          created_at?: string
          email_type?: string
          error_message?: string | null
          id?: string
          metadata?: Json | null
          recipient?: string | null
          status?: string
          subject?: string | null
        }
        Relationships: []
      }
      email_templates: {
        Row: {
          body_html: string
          body_text: string | null
          created_at: string
          description: string | null
          id: string
          is_active: boolean
          name: string
          subject: string
          updated_at: string
          variables: Json | null
        }
        Insert: {
          body_html: string
          body_text?: string | null
          created_at?: string
          description?: string | null
          id?: string
          is_active?: boolean
          name: string
          subject: string
          updated_at?: string
          variables?: Json | null
        }
        Update: {
          body_html?: string
          body_text?: string | null
          created_at?: string
          description?: string | null
          id?: string
          is_active?: boolean
          name?: string
          subject?: string
          updated_at?: string
          variables?: Json | null
        }
        Relationships: []
      }
      events: {
        Row: {
          all_day: boolean | null
          color: string | null
          created_at: string
          description: string | null
          end_date: string | null
          event_type: string
          id: string
          is_public: boolean | null
          location: string | null
          organizer_id: string | null
          start_date: string
          title: string
          updated_at: string
        }
        Insert: {
          all_day?: boolean | null
          color?: string | null
          created_at?: string
          description?: string | null
          end_date?: string | null
          event_type?: string
          id?: string
          is_public?: boolean | null
          location?: string | null
          organizer_id?: string | null
          start_date: string
          title: string
          updated_at?: string
        }
        Update: {
          all_day?: boolean | null
          color?: string | null
          created_at?: string
          description?: string | null
          end_date?: string | null
          event_type?: string
          id?: string
          is_public?: boolean | null
          location?: string | null
          organizer_id?: string | null
          start_date?: string
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "events_organizer_id_fkey"
            columns: ["organizer_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      fil_comments: {
        Row: {
          author_name: string
          content: string
          created_at: string
          id: string
          item_id: string
          item_type: string
          status: string
        }
        Insert: {
          author_name: string
          content: string
          created_at?: string
          id?: string
          item_id: string
          item_type: string
          status?: string
        }
        Update: {
          author_name?: string
          content?: string
          created_at?: string
          id?: string
          item_id?: string
          item_type?: string
          status?: string
        }
        Relationships: []
      }
      fil_reactions: {
        Row: {
          created_at: string
          id: string
          item_id: string
          item_type: string
          session_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          item_id: string
          item_type: string
          session_id: string
        }
        Update: {
          created_at?: string
          id?: string
          item_id?: string
          item_type?: string
          session_id?: string
        }
        Relationships: []
      }
      flash_banners: {
        Row: {
          created_at: string | null
          created_by: string | null
          end_date: string
          id: string
          is_active: boolean | null
          link: string | null
          message: string
          start_date: string
          type: string
          updated_at: string | null
        }
        Insert: {
          created_at?: string | null
          created_by?: string | null
          end_date: string
          id?: string
          is_active?: boolean | null
          link?: string | null
          message: string
          start_date?: string
          type: string
          updated_at?: string | null
        }
        Update: {
          created_at?: string | null
          created_by?: string | null
          end_date?: string
          id?: string
          is_active?: boolean | null
          link?: string | null
          message?: string
          start_date?: string
          type?: string
          updated_at?: string | null
        }
        Relationships: []
      }
      formation_inscriptions: {
        Row: {
          adresse_direction: string | null
          adresse_personnelle: string | null
          code_postal_direction: string | null
          code_postal_personnel: string | null
          created_at: string | null
          direction_rattachement: string | null
          email: string
          id: string
          lieu_travail: string | null
          niveau_fonction: string | null
          nom: string
          nom_drh: string | null
          nom_entreprise: string | null
          numero_departement: string | null
          prenom: string
          region_fo: string | null
          session_id: string | null
          statut_inscription: string | null
          telephone: string | null
          updated_at: string | null
          ville_direction: string | null
          ville_personnelle: string | null
        }
        Insert: {
          adresse_direction?: string | null
          adresse_personnelle?: string | null
          code_postal_direction?: string | null
          code_postal_personnel?: string | null
          created_at?: string | null
          direction_rattachement?: string | null
          email: string
          id?: string
          lieu_travail?: string | null
          niveau_fonction?: string | null
          nom: string
          nom_drh?: string | null
          nom_entreprise?: string | null
          numero_departement?: string | null
          prenom: string
          region_fo?: string | null
          session_id?: string | null
          statut_inscription?: string | null
          telephone?: string | null
          updated_at?: string | null
          ville_direction?: string | null
          ville_personnelle?: string | null
        }
        Update: {
          adresse_direction?: string | null
          adresse_personnelle?: string | null
          code_postal_direction?: string | null
          code_postal_personnel?: string | null
          created_at?: string | null
          direction_rattachement?: string | null
          email?: string
          id?: string
          lieu_travail?: string | null
          niveau_fonction?: string | null
          nom?: string
          nom_drh?: string | null
          nom_entreprise?: string | null
          numero_departement?: string | null
          prenom?: string
          region_fo?: string | null
          session_id?: string | null
          statut_inscription?: string | null
          telephone?: string | null
          updated_at?: string | null
          ville_direction?: string | null
          ville_personnelle?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "formation_inscriptions_session_id_fkey"
            columns: ["session_id"]
            isOneToOne: false
            referencedRelation: "formation_sessions"
            referencedColumns: ["id"]
          },
        ]
      }
      formation_participants: {
        Row: {
          created_at: string
          formation_id: string | null
          id: string
          status: string | null
          user_id: string | null
        }
        Insert: {
          created_at?: string
          formation_id?: string | null
          id?: string
          status?: string | null
          user_id?: string | null
        }
        Update: {
          created_at?: string
          formation_id?: string | null
          id?: string
          status?: string | null
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "formation_participants_formation_id_fkey"
            columns: ["formation_id"]
            isOneToOne: false
            referencedRelation: "formations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "formation_participants_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      formation_requests: {
        Row: {
          city: string
          company: string
          company_address: string | null
          company_city: string | null
          company_postal_code: string | null
          created_at: string
          departement: string
          department_name: string | null
          efo_status: string
          email: string
          employer_notice_date: string | null
          employer_response: string | null
          first_level_completed: boolean
          first_name: string
          fo_member_current: boolean
          formation_title: string
          hr_contact_name: string | null
          id: string
          job_title: string | null
          last_name: string
          local_union: string | null
          notes: string | null
          personal_address: string
          phone: string | null
          postal_code: string
          region: string
          session_end: string
          session_start: string
          stage_number: string | null
          status: string
          training_location: string | null
          union_secretary: string | null
          work_location: string | null
        }
        Insert: {
          city: string
          company: string
          company_address?: string | null
          company_city?: string | null
          company_postal_code?: string | null
          created_at?: string
          departement?: string
          department_name?: string | null
          efo_status?: string
          email: string
          employer_notice_date?: string | null
          employer_response?: string | null
          first_level_completed?: boolean
          first_name: string
          fo_member_current?: boolean
          formation_title: string
          hr_contact_name?: string | null
          id?: string
          job_title?: string | null
          last_name: string
          local_union?: string | null
          notes?: string | null
          personal_address: string
          phone?: string | null
          postal_code: string
          region?: string
          session_end: string
          session_start: string
          stage_number?: string | null
          status?: string
          training_location?: string | null
          union_secretary?: string | null
          work_location?: string | null
        }
        Update: {
          city?: string
          company?: string
          company_address?: string | null
          company_city?: string | null
          company_postal_code?: string | null
          created_at?: string
          departement?: string
          department_name?: string | null
          efo_status?: string
          email?: string
          employer_notice_date?: string | null
          employer_response?: string | null
          first_level_completed?: boolean
          first_name?: string
          fo_member_current?: boolean
          formation_title?: string
          hr_contact_name?: string | null
          id?: string
          job_title?: string | null
          last_name?: string
          local_union?: string | null
          notes?: string | null
          personal_address?: string
          phone?: string | null
          postal_code?: string
          region?: string
          session_end?: string
          session_start?: string
          stage_number?: string | null
          status?: string
          training_location?: string | null
          union_secretary?: string | null
          work_location?: string | null
        }
        Relationships: []
      }
      formation_sessions: {
        Row: {
          adresse_formation: string | null
          code_postal: string
          created_at: string | null
          date_debut: string
          date_fin: string
          id: string
          intitule: string
          lieu: string
          places_max: number | null
          places_restantes: number | null
          statut: string | null
          type_formation: string
          updated_at: string | null
        }
        Insert: {
          adresse_formation?: string | null
          code_postal: string
          created_at?: string | null
          date_debut: string
          date_fin: string
          id?: string
          intitule: string
          lieu: string
          places_max?: number | null
          places_restantes?: number | null
          statut?: string | null
          type_formation: string
          updated_at?: string | null
        }
        Update: {
          adresse_formation?: string | null
          code_postal?: string
          created_at?: string | null
          date_debut?: string
          date_fin?: string
          id?: string
          intitule?: string
          lieu?: string
          places_max?: number | null
          places_restantes?: number | null
          statut?: string | null
          type_formation?: string
          updated_at?: string | null
        }
        Relationships: []
      }
      formations: {
        Row: {
          created_at: string
          date_formation: string
          description: string | null
          duree_heures: number | null
          formateur: string | null
          id: string
          lieu: string | null
          max_participants: number | null
          status: string | null
          titre: string
          updated_at: string
        }
        Insert: {
          created_at?: string
          date_formation: string
          description?: string | null
          duree_heures?: number | null
          formateur?: string | null
          id?: string
          lieu?: string | null
          max_participants?: number | null
          status?: string | null
          titre: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          date_formation?: string
          description?: string | null
          duree_heures?: number | null
          formateur?: string | null
          id?: string
          lieu?: string | null
          max_participants?: number | null
          status?: string | null
          titre?: string
          updated_at?: string
        }
        Relationships: []
      }
      meeting_history: {
        Row: {
          created_at: string
          display_name: string
          duration_minutes: number | null
          ended_at: string | null
          id: string
          meeting_link: string | null
          notes: string | null
          participant_count: number | null
          room_name: string
          started_at: string
          user_id: string | null
          user_role: string
        }
        Insert: {
          created_at?: string
          display_name: string
          duration_minutes?: number | null
          ended_at?: string | null
          id?: string
          meeting_link?: string | null
          notes?: string | null
          participant_count?: number | null
          room_name: string
          started_at?: string
          user_id?: string | null
          user_role?: string
        }
        Update: {
          created_at?: string
          display_name?: string
          duration_minutes?: number | null
          ended_at?: string | null
          id?: string
          meeting_link?: string | null
          notes?: string | null
          participant_count?: number | null
          room_name?: string
          started_at?: string
          user_id?: string | null
          user_role?: string
        }
        Relationships: [
          {
            foreignKeyName: "meeting_history_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      menu_items: {
        Row: {
          created_at: string
          display_order: number
          href: string
          icon: string | null
          id: string
          is_visible: boolean
          label: string
          open_in_new_tab: boolean
          parent_group: string | null
          parent_id: string | null
          profile_id: string
          requires_auth: boolean
          updated_at: string
        }
        Insert: {
          created_at?: string
          display_order?: number
          href: string
          icon?: string | null
          id?: string
          is_visible?: boolean
          label: string
          open_in_new_tab?: boolean
          parent_group?: string | null
          parent_id?: string | null
          profile_id: string
          requires_auth?: boolean
          updated_at?: string
        }
        Update: {
          created_at?: string
          display_order?: number
          href?: string
          icon?: string | null
          id?: string
          is_visible?: boolean
          label?: string
          open_in_new_tab?: boolean
          parent_group?: string | null
          parent_id?: string | null
          profile_id?: string
          requires_auth?: boolean
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "menu_items_parent_id_fkey"
            columns: ["parent_id"]
            isOneToOne: false
            referencedRelation: "menu_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "menu_items_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "menu_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      menu_profiles: {
        Row: {
          created_at: string
          description: string | null
          id: string
          is_active: boolean
          name: string
          updated_at: string
        }
        Insert: {
          created_at?: string
          description?: string | null
          id?: string
          is_active?: boolean
          name: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          description?: string | null
          id?: string
          is_active?: boolean
          name?: string
          updated_at?: string
        }
        Relationships: []
      }
      nao_2026_responses: {
        Row: {
          anciennete: string | null
          categorie: string | null
          created_at: string | null
          egalite_commentaire: string | null
          egalite_priorite: string | null
          id: string
          message_deleguees: string | null
          salaires_commentaire: string | null
          salaires_priorite: string | null
          salaires_type_augmentation: string | null
          satisfaction_globale: number | null
          site: string | null
          situation_personnelle: string | null
          social_commentaire: string | null
          social_priorite: string | null
          temps_commentaire: string | null
          temps_priorite: string | null
          top5: string[] | null
        }
        Insert: {
          anciennete?: string | null
          categorie?: string | null
          created_at?: string | null
          egalite_commentaire?: string | null
          egalite_priorite?: string | null
          id?: string
          message_deleguees?: string | null
          salaires_commentaire?: string | null
          salaires_priorite?: string | null
          salaires_type_augmentation?: string | null
          satisfaction_globale?: number | null
          site?: string | null
          situation_personnelle?: string | null
          social_commentaire?: string | null
          social_priorite?: string | null
          temps_commentaire?: string | null
          temps_priorite?: string | null
          top5?: string[] | null
        }
        Update: {
          anciennete?: string | null
          categorie?: string | null
          created_at?: string | null
          egalite_commentaire?: string | null
          egalite_priorite?: string | null
          id?: string
          message_deleguees?: string | null
          salaires_commentaire?: string | null
          salaires_priorite?: string | null
          salaires_type_augmentation?: string | null
          satisfaction_globale?: number | null
          site?: string | null
          situation_personnelle?: string | null
          social_commentaire?: string | null
          social_priorite?: string | null
          temps_commentaire?: string | null
          temps_priorite?: string | null
          top5?: string[] | null
        }
        Relationships: []
      }
      nao_sessions: {
        Row: {
          badge_label: string
          created_at: string | null
          date_session: string
          description: string
          id: string
          ordre: number
          statut: string
          titre: string
          updated_at: string | null
        }
        Insert: {
          badge_label: string
          created_at?: string | null
          date_session: string
          description: string
          id?: string
          ordre: number
          statut: string
          titre: string
          updated_at?: string | null
        }
        Update: {
          badge_label?: string
          created_at?: string | null
          date_session?: string
          description?: string
          id?: string
          ordre?: number
          statut?: string
          titre?: string
          updated_at?: string | null
        }
        Relationships: []
      }
      newsletter_sends: {
        Row: {
          error_details: string | null
          failed_sends: number | null
          id: string
          newsletter_id: string
          sent_at: string
          sent_by: string
          status: string
          successful_sends: number | null
          total_recipients: number | null
        }
        Insert: {
          error_details?: string | null
          failed_sends?: number | null
          id?: string
          newsletter_id: string
          sent_at?: string
          sent_by: string
          status?: string
          successful_sends?: number | null
          total_recipients?: number | null
        }
        Update: {
          error_details?: string | null
          failed_sends?: number | null
          id?: string
          newsletter_id?: string
          sent_at?: string
          sent_by?: string
          status?: string
          successful_sends?: number | null
          total_recipients?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "newsletter_sends_newsletter_id_fkey"
            columns: ["newsletter_id"]
            isOneToOne: false
            referencedRelation: "newsletters"
            referencedColumns: ["id"]
          },
        ]
      }
      newsletter_subscribers: {
        Row: {
          email: string
          id: string
          is_active: boolean
          subscribed_at: string
          unsubscribe_token: string
          unsubscribed_at: string | null
        }
        Insert: {
          email: string
          id?: string
          is_active?: boolean
          subscribed_at?: string
          unsubscribe_token?: string
          unsubscribed_at?: string | null
        }
        Update: {
          email?: string
          id?: string
          is_active?: boolean
          subscribed_at?: string
          unsubscribe_token?: string
          unsubscribed_at?: string | null
        }
        Relationships: []
      }
      newsletters: {
        Row: {
          body_html: string
          body_text: string | null
          created_at: string
          created_by: string | null
          id: string
          subject: string
          title: string
          updated_at: string
        }
        Insert: {
          body_html: string
          body_text?: string | null
          created_at?: string
          created_by?: string | null
          id?: string
          subject: string
          title: string
          updated_at?: string
        }
        Update: {
          body_html?: string
          body_text?: string | null
          created_at?: string
          created_by?: string | null
          id?: string
          subject?: string
          title?: string
          updated_at?: string
        }
        Relationships: []
      }
      nextcloud_folder_permissions: {
        Row: {
          can_download: boolean | null
          can_read: boolean | null
          created_at: string | null
          folder_path: string
          id: string
          role: string
          updated_at: string | null
        }
        Insert: {
          can_download?: boolean | null
          can_read?: boolean | null
          created_at?: string | null
          folder_path: string
          id?: string
          role: string
          updated_at?: string | null
        }
        Update: {
          can_download?: boolean | null
          can_read?: boolean | null
          created_at?: string | null
          folder_path?: string
          id?: string
          role?: string
          updated_at?: string | null
        }
        Relationships: []
      }
      notification_preferences: {
        Row: {
          created_at: string
          id: string
          notify_actions: boolean
          notify_articles: boolean
          notify_formations: boolean
          notify_whatsapp: boolean
          updated_at: string
          user_id: string
          whatsapp_number: string | null
        }
        Insert: {
          created_at?: string
          id?: string
          notify_actions?: boolean
          notify_articles?: boolean
          notify_formations?: boolean
          notify_whatsapp?: boolean
          updated_at?: string
          user_id: string
          whatsapp_number?: string | null
        }
        Update: {
          created_at?: string
          id?: string
          notify_actions?: boolean
          notify_articles?: boolean
          notify_formations?: boolean
          notify_whatsapp?: boolean
          updated_at?: string
          user_id?: string
          whatsapp_number?: string | null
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
      notifications: {
        Row: {
          archived: boolean
          created_at: string
          id: string
          is_read: boolean
          link: string | null
          message: string
          title: string
          type: string
          user_id: string
        }
        Insert: {
          archived?: boolean
          created_at?: string
          id?: string
          is_read?: boolean
          link?: string | null
          message: string
          title: string
          type?: string
          user_id: string
        }
        Update: {
          archived?: boolean
          created_at?: string
          id?: string
          is_read?: boolean
          link?: string | null
          message?: string
          title?: string
          type?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "notifications_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      participation_colleges: {
        Row: {
          display_order: number | null
          id: string
          nom: string
          snapshot_id: string | null
          sup_inscrits: number
          sup_taux: number
          sup_votants: number
          taux_college: number
          tit_inscrits: number
          tit_taux: number
          tit_votants: number
        }
        Insert: {
          display_order?: number | null
          id?: string
          nom: string
          snapshot_id?: string | null
          sup_inscrits: number
          sup_taux: number
          sup_votants: number
          taux_college: number
          tit_inscrits: number
          tit_taux: number
          tit_votants: number
        }
        Update: {
          display_order?: number | null
          id?: string
          nom?: string
          snapshot_id?: string | null
          sup_inscrits?: number
          sup_taux?: number
          sup_votants?: number
          taux_college?: number
          tit_inscrits?: number
          tit_taux?: number
          tit_votants?: number
        }
        Relationships: [
          {
            foreignKeyName: "participation_colleges_snapshot_id_fkey"
            columns: ["snapshot_id"]
            isOneToOne: false
            referencedRelation: "participation_snapshots"
            referencedColumns: ["id"]
          },
        ]
      }
      participation_snapshots: {
        Row: {
          created_at: string | null
          date: string
          heure: string
          id: string
          taux_etablissement: number
        }
        Insert: {
          created_at?: string | null
          date: string
          heure: string
          id?: string
          taux_etablissement: number
        }
        Update: {
          created_at?: string | null
          date?: string
          heure?: string
          id?: string
          taux_etablissement?: number
        }
        Relationships: []
      }
      passkey_credentials: {
        Row: {
          backed_up: boolean | null
          counter: number
          created_at: string | null
          credential_id: string
          device_type: string | null
          friendly_name: string | null
          id: string
          last_used_at: string | null
          public_key: string
          transports: string[] | null
          user_id: string
        }
        Insert: {
          backed_up?: boolean | null
          counter?: number
          created_at?: string | null
          credential_id: string
          device_type?: string | null
          friendly_name?: string | null
          id?: string
          last_used_at?: string | null
          public_key: string
          transports?: string[] | null
          user_id: string
        }
        Update: {
          backed_up?: boolean | null
          counter?: number
          created_at?: string | null
          credential_id?: string
          device_type?: string | null
          friendly_name?: string | null
          id?: string
          last_used_at?: string | null
          public_key?: string
          transports?: string[] | null
          user_id?: string
        }
        Relationships: []
      }
      permanence_demandes: {
        Row: {
          created_at: string
          date_souhaitee: string
          email: string
          entreprise: string | null
          id: string
          message: string | null
          nom: string
          prenom: string
          statut: string
          sujet: string
          telephone: string | null
          updated_at: string
        }
        Insert: {
          created_at?: string
          date_souhaitee: string
          email: string
          entreprise?: string | null
          id?: string
          message?: string | null
          nom: string
          prenom: string
          statut?: string
          sujet: string
          telephone?: string | null
          updated_at?: string
        }
        Update: {
          created_at?: string
          date_souhaitee?: string
          email?: string
          entreprise?: string | null
          id?: string
          message?: string | null
          nom?: string
          prenom?: string
          statut?: string
          sujet?: string
          telephone?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      permanence_rdv: {
        Row: {
          created_at: string
          id: string
          message: string | null
          note_delegue: string | null
          permanence_id: string
          statut: string
          sujet: string | null
          user_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          message?: string | null
          note_delegue?: string | null
          permanence_id: string
          statut?: string
          sujet?: string | null
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          message?: string | null
          note_delegue?: string | null
          permanence_id?: string
          statut?: string
          sujet?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "permanence_rdv_permanence_id_fkey"
            columns: ["permanence_id"]
            isOneToOne: false
            referencedRelation: "permanences"
            referencedColumns: ["id"]
          },
        ]
      }
      permanences: {
        Row: {
          created_at: string
          date_permanence: string
          delegue_nom: string | null
          heure_debut: string
          heure_fin: string
          id: string
          lieu: string | null
          places_total: number
          published: boolean
          statut: string
          titre: string
          type: string
          visio_lien: string | null
        }
        Insert: {
          created_at?: string
          date_permanence: string
          delegue_nom?: string | null
          heure_debut: string
          heure_fin: string
          id?: string
          lieu?: string | null
          places_total?: number
          published?: boolean
          statut?: string
          titre: string
          type?: string
          visio_lien?: string | null
        }
        Update: {
          created_at?: string
          date_permanence?: string
          delegue_nom?: string | null
          heure_debut?: string
          heure_fin?: string
          id?: string
          lieu?: string | null
          places_total?: number
          published?: boolean
          statut?: string
          titre?: string
          type?: string
          visio_lien?: string | null
        }
        Relationships: []
      }
      permissions: {
        Row: {
          category: string
          created_at: string
          description: string
          id: string
          name: Database["public"]["Enums"]["permission_type"]
        }
        Insert: {
          category?: string
          created_at?: string
          description: string
          id?: string
          name: Database["public"]["Enums"]["permission_type"]
        }
        Update: {
          category?: string
          created_at?: string
          description?: string
          id?: string
          name?: Database["public"]["Enums"]["permission_type"]
        }
        Relationships: []
      }
      podcasts: {
        Row: {
          audio_url: string
          cover_url: string | null
          created_at: string
          description: string | null
          duration_seconds: number | null
          episode_number: number
          id: string
          is_members_only: boolean
          is_published: boolean
          published_at: string | null
          title: string
          transcript: string | null
        }
        Insert: {
          audio_url: string
          cover_url?: string | null
          created_at?: string
          description?: string | null
          duration_seconds?: number | null
          episode_number: number
          id?: string
          is_members_only?: boolean
          is_published?: boolean
          published_at?: string | null
          title: string
          transcript?: string | null
        }
        Update: {
          audio_url?: string
          cover_url?: string | null
          created_at?: string
          description?: string | null
          duration_seconds?: number | null
          episode_number?: number
          id?: string
          is_members_only?: boolean
          is_published?: boolean
          published_at?: string | null
          title?: string
          transcript?: string | null
        }
        Relationships: []
      }
      popups: {
        Row: {
          button_text: string | null
          button_url: string | null
          content: string
          created_at: string
          created_by: string | null
          display_frequency: string | null
          end_date: string | null
          id: string
          image_url: string | null
          is_active: boolean
          newsletter_enabled: boolean
          position: string | null
          show_to_anonymous: boolean
          show_to_authenticated: boolean
          start_date: string | null
          title: string
          updated_at: string
        }
        Insert: {
          button_text?: string | null
          button_url?: string | null
          content: string
          created_at?: string
          created_by?: string | null
          display_frequency?: string | null
          end_date?: string | null
          id?: string
          image_url?: string | null
          is_active?: boolean
          newsletter_enabled?: boolean
          position?: string | null
          show_to_anonymous?: boolean
          show_to_authenticated?: boolean
          start_date?: string | null
          title: string
          updated_at?: string
        }
        Update: {
          button_text?: string | null
          button_url?: string | null
          content?: string
          created_at?: string
          created_by?: string | null
          display_frequency?: string | null
          end_date?: string | null
          id?: string
          image_url?: string | null
          is_active?: boolean
          newsletter_enabled?: boolean
          position?: string | null
          show_to_anonymous?: boolean
          show_to_authenticated?: boolean
          start_date?: string | null
          title?: string
          updated_at?: string
        }
        Relationships: []
      }
      profiles: {
        Row: {
          access_key: string | null
          avatar_url: string | null
          created_at: string
          email: string
          first_name: string
          id: string
          last_name: string
          phone: string | null
          status: Database["public"]["Enums"]["member_status"]
          updated_at: string
        }
        Insert: {
          access_key?: string | null
          avatar_url?: string | null
          created_at?: string
          email: string
          first_name: string
          id: string
          last_name: string
          phone?: string | null
          status?: Database["public"]["Enums"]["member_status"]
          updated_at?: string
        }
        Update: {
          access_key?: string | null
          avatar_url?: string | null
          created_at?: string
          email?: string
          first_name?: string
          id?: string
          last_name?: string
          phone?: string | null
          status?: Database["public"]["Enums"]["member_status"]
          updated_at?: string
        }
        Relationships: []
      }
      push_subscriptions: {
        Row: {
          auth: string
          created_at: string
          endpoint: string
          id: string
          p256dh: string
          user_id: string
        }
        Insert: {
          auth: string
          created_at?: string
          endpoint: string
          id?: string
          p256dh: string
          user_id: string
        }
        Update: {
          auth?: string
          created_at?: string
          endpoint?: string
          id?: string
          p256dh?: string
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
      pv_documents: {
        Row: {
          chunk_index: number
          content: string
          created_at: string | null
          embedding: string | null
          filename: string
          id: number
          metadata: Json | null
          original_filename: string | null
          updated_at: string | null
        }
        Insert: {
          chunk_index: number
          content: string
          created_at?: string | null
          embedding?: string | null
          filename: string
          id?: number
          metadata?: Json | null
          original_filename?: string | null
          updated_at?: string | null
        }
        Update: {
          chunk_index?: number
          content?: string
          created_at?: string | null
          embedding?: string | null
          filename?: string
          id?: number
          metadata?: Json | null
          original_filename?: string | null
          updated_at?: string | null
        }
        Relationships: []
      }
      rate_limits: {
        Row: {
          created_at: string
          endpoint: string
          id: string
          ip_address: string
          request_count: number
          updated_at: string
          window_start: string
        }
        Insert: {
          created_at?: string
          endpoint: string
          id?: string
          ip_address: string
          request_count?: number
          updated_at?: string
          window_start?: string
        }
        Update: {
          created_at?: string
          endpoint?: string
          id?: string
          ip_address?: string
          request_count?: number
          updated_at?: string
          window_start?: string
        }
        Relationships: []
      }
      reclamation_attachments: {
        Row: {
          created_at: string
          file_name: string
          file_path: string
          file_size: number | null
          id: string
          mime_type: string | null
          reclamation_id: string
        }
        Insert: {
          created_at?: string
          file_name: string
          file_path: string
          file_size?: number | null
          id?: string
          mime_type?: string | null
          reclamation_id: string
        }
        Update: {
          created_at?: string
          file_name?: string
          file_path?: string
          file_size?: number | null
          id?: string
          mime_type?: string | null
          reclamation_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "reclamation_attachments_reclamation_id_fkey"
            columns: ["reclamation_id"]
            isOneToOne: false
            referencedRelation: "reclamations"
            referencedColumns: ["id"]
          },
        ]
      }
      reclamation_messages: {
        Row: {
          author_id: string | null
          content: string
          created_at: string
          id: string
          is_admin: boolean
          reclamation_id: string
        }
        Insert: {
          author_id?: string | null
          content: string
          created_at?: string
          id?: string
          is_admin?: boolean
          reclamation_id: string
        }
        Update: {
          author_id?: string | null
          content?: string
          created_at?: string
          id?: string
          is_admin?: boolean
          reclamation_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "reclamation_messages_reclamation_id_fkey"
            columns: ["reclamation_id"]
            isOneToOne: false
            referencedRelation: "reclamations"
            referencedColumns: ["id"]
          },
        ]
      }
      reclamations: {
        Row: {
          category: string
          created_at: string
          description: string
          entity: string
          id: string
          priority: string
          status: string
          title: string
          updated_at: string
          user_email: string | null
          user_id: string
        }
        Insert: {
          category?: string
          created_at?: string
          description: string
          entity?: string
          id?: string
          priority?: string
          status?: string
          title: string
          updated_at?: string
          user_email?: string | null
          user_id: string
        }
        Update: {
          category?: string
          created_at?: string
          description?: string
          entity?: string
          id?: string
          priority?: string
          status?: string
          title?: string
          updated_at?: string
          user_email?: string | null
          user_id?: string
        }
        Relationships: []
      }
      representatives: {
        Row: {
          actif: boolean
          avatar_letters: string | null
          created_at: string
          email: string
          entity: string
          id: string
          mandat: string
          nom: string
          ordre: number
          photo_url: string | null
          poste: string
          region: string
          telephone: string
          updated_at: string
        }
        Insert: {
          actif?: boolean
          avatar_letters?: string | null
          created_at?: string
          email?: string
          entity?: string
          id?: string
          mandat?: string
          nom: string
          ordre?: number
          photo_url?: string | null
          poste?: string
          region?: string
          telephone?: string
          updated_at?: string
        }
        Update: {
          actif?: boolean
          avatar_letters?: string | null
          created_at?: string
          email?: string
          entity?: string
          id?: string
          mandat?: string
          nom?: string
          ordre?: number
          photo_url?: string | null
          poste?: string
          region?: string
          telephone?: string
          updated_at?: string
        }
        Relationships: []
      }
      role_permissions: {
        Row: {
          created_at: string
          id: string
          permission_id: string
          role: Database["public"]["Enums"]["user_role"]
        }
        Insert: {
          created_at?: string
          id?: string
          permission_id: string
          role: Database["public"]["Enums"]["user_role"]
        }
        Update: {
          created_at?: string
          id?: string
          permission_id?: string
          role?: Database["public"]["Enums"]["user_role"]
        }
        Relationships: [
          {
            foreignKeyName: "role_permissions_permission_id_fkey"
            columns: ["permission_id"]
            isOneToOne: false
            referencedRelation: "permissions"
            referencedColumns: ["id"]
          },
        ]
      }
      site_content: {
        Row: {
          id: string
          key: string
          updated_at: string | null
          value: string
        }
        Insert: {
          id?: string
          key: string
          updated_at?: string | null
          value: string
        }
        Update: {
          id?: string
          key?: string
          updated_at?: string | null
          value?: string
        }
        Relationships: []
      }
      smtp_config: {
        Row: {
          created_at: string
          from_email: string
          from_name: string | null
          host: string
          id: string
          is_active: boolean
          name: string
          port: number
          updated_at: string
          username: string
        }
        Insert: {
          created_at?: string
          from_email: string
          from_name?: string | null
          host: string
          id?: string
          is_active?: boolean
          name: string
          port: number
          updated_at?: string
          username: string
        }
        Update: {
          created_at?: string
          from_email?: string
          from_name?: string | null
          host?: string
          id?: string
          is_active?: boolean
          name?: string
          port?: number
          updated_at?: string
          username?: string
        }
        Relationships: []
      }
      survey_email_verifications: {
        Row: {
          code_hash: string
          created_at: string
          email_hash: string
          expires_at: string
          id: string
          survey_id: string
          used_at: string | null
        }
        Insert: {
          code_hash: string
          created_at?: string
          email_hash: string
          expires_at: string
          id?: string
          survey_id: string
          used_at?: string | null
        }
        Update: {
          code_hash?: string
          created_at?: string
          email_hash?: string
          expires_at?: string
          id?: string
          survey_id?: string
          used_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "survey_email_verifications_survey_id_fkey"
            columns: ["survey_id"]
            isOneToOne: false
            referencedRelation: "surveys"
            referencedColumns: ["id"]
          },
        ]
      }
      survey_external_participants: {
        Row: {
          created_at: string
          email_hash: string
          first_name: string
          id: string
          last_name: string
          survey_id: string
        }
        Insert: {
          created_at?: string
          email_hash: string
          first_name: string
          id?: string
          last_name: string
          survey_id: string
        }
        Update: {
          created_at?: string
          email_hash?: string
          first_name?: string
          id?: string
          last_name?: string
          survey_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "survey_external_participants_survey_id_fkey"
            columns: ["survey_id"]
            isOneToOne: false
            referencedRelation: "surveys"
            referencedColumns: ["id"]
          },
        ]
      }
      survey_options: {
        Row: {
          display_order: number
          id: string
          option_text: string
          question_id: string
        }
        Insert: {
          display_order?: number
          id?: string
          option_text: string
          question_id: string
        }
        Update: {
          display_order?: number
          id?: string
          option_text?: string
          question_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "survey_options_question_id_fkey"
            columns: ["question_id"]
            isOneToOne: false
            referencedRelation: "survey_questions"
            referencedColumns: ["id"]
          },
        ]
      }
      survey_questions: {
        Row: {
          created_at: string
          display_order: number
          id: string
          question_text: string
          question_type: string
          survey_id: string
        }
        Insert: {
          created_at?: string
          display_order?: number
          id?: string
          question_text: string
          question_type?: string
          survey_id: string
        }
        Update: {
          created_at?: string
          display_order?: number
          id?: string
          question_text?: string
          question_type?: string
          survey_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "survey_questions_survey_id_fkey"
            columns: ["survey_id"]
            isOneToOne: false
            referencedRelation: "surveys"
            referencedColumns: ["id"]
          },
        ]
      }
      survey_responses: {
        Row: {
          created_at: string
          external_participant_id: string | null
          id: string
          option_id: string | null
          question_id: string
          survey_id: string
          text_response: string | null
          user_id: string | null
        }
        Insert: {
          created_at?: string
          external_participant_id?: string | null
          id?: string
          option_id?: string | null
          question_id: string
          survey_id: string
          text_response?: string | null
          user_id?: string | null
        }
        Update: {
          created_at?: string
          external_participant_id?: string | null
          id?: string
          option_id?: string | null
          question_id?: string
          survey_id?: string
          text_response?: string | null
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "survey_responses_external_participant_id_fkey"
            columns: ["external_participant_id"]
            isOneToOne: false
            referencedRelation: "survey_external_participants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "survey_responses_option_id_fkey"
            columns: ["option_id"]
            isOneToOne: false
            referencedRelation: "survey_options"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "survey_responses_question_id_fkey"
            columns: ["question_id"]
            isOneToOne: false
            referencedRelation: "survey_questions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "survey_responses_survey_id_fkey"
            columns: ["survey_id"]
            isOneToOne: false
            referencedRelation: "surveys"
            referencedColumns: ["id"]
          },
        ]
      }
      surveys: {
        Row: {
          allow_multiple_votes: boolean
          allowed_email_domain: string
          created_at: string
          created_by: string | null
          description: string | null
          ends_at: string | null
          id: string
          is_active: boolean
          is_anonymous: boolean
          participation_mode: string
          starts_at: string | null
          title: string
          updated_at: string
        }
        Insert: {
          allow_multiple_votes?: boolean
          allowed_email_domain?: string
          created_at?: string
          created_by?: string | null
          description?: string | null
          ends_at?: string | null
          id?: string
          is_active?: boolean
          is_anonymous?: boolean
          participation_mode?: string
          starts_at?: string | null
          title: string
          updated_at?: string
        }
        Update: {
          allow_multiple_votes?: boolean
          allowed_email_domain?: string
          created_at?: string
          created_by?: string | null
          description?: string | null
          ends_at?: string | null
          id?: string
          is_active?: boolean
          is_anonymous?: boolean
          participation_mode?: string
          starts_at?: string | null
          title?: string
          updated_at?: string
        }
        Relationships: []
      }
      tracts: {
        Row: {
          body: string | null
          created_at: string
          created_by: string | null
          file_url: string | null
          footer: string | null
          id: string
          image_url: string | null
          is_published: boolean
          layout_id: string
          published_at: string | null
          subtitle: string | null
          theme_id: string
          title: string
          updated_at: string
        }
        Insert: {
          body?: string | null
          created_at?: string
          created_by?: string | null
          file_url?: string | null
          footer?: string | null
          id?: string
          image_url?: string | null
          is_published?: boolean
          layout_id?: string
          published_at?: string | null
          subtitle?: string | null
          theme_id?: string
          title: string
          updated_at?: string
        }
        Update: {
          body?: string | null
          created_at?: string
          created_by?: string | null
          file_url?: string | null
          footer?: string | null
          id?: string
          image_url?: string | null
          is_published?: boolean
          layout_id?: string
          published_at?: string | null
          subtitle?: string | null
          theme_id?: string
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "tracts_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      upload_diagnostics: {
        Row: {
          created_at: string
          detail: Json | null
          id: string
          session_id: string | null
          step: string
          user_agent: string | null
          user_id: string | null
        }
        Insert: {
          created_at?: string
          detail?: Json | null
          id?: string
          session_id?: string | null
          step: string
          user_agent?: string | null
          user_id?: string | null
        }
        Update: {
          created_at?: string
          detail?: Json | null
          id?: string
          session_id?: string | null
          step?: string
          user_agent?: string | null
          user_id?: string | null
        }
        Relationships: []
      }
      user_documents: {
        Row: {
          created_at: string
          description: string | null
          file_name: string
          file_path: string
          file_size: number | null
          file_type: string | null
          folder_id: string | null
          id: string
          is_public: boolean
          title: string
          updated_at: string
          user_id: string
        }
        Insert: {
          created_at?: string
          description?: string | null
          file_name: string
          file_path: string
          file_size?: number | null
          file_type?: string | null
          folder_id?: string | null
          id?: string
          is_public?: boolean
          title: string
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          description?: string | null
          file_name?: string
          file_path?: string
          file_size?: number | null
          file_type?: string | null
          folder_id?: string | null
          id?: string
          is_public?: boolean
          title?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "user_documents_folder_id_fkey"
            columns: ["folder_id"]
            isOneToOne: false
            referencedRelation: "document_folders"
            referencedColumns: ["id"]
          },
        ]
      }
      user_mandates: {
        Row: {
          assigned_at: string
          assigned_by: string | null
          id: string
          mandate_type: Database["public"]["Enums"]["mandate_type"]
          user_id: string
        }
        Insert: {
          assigned_at?: string
          assigned_by?: string | null
          id?: string
          mandate_type: Database["public"]["Enums"]["mandate_type"]
          user_id: string
        }
        Update: {
          assigned_at?: string
          assigned_by?: string | null
          id?: string
          mandate_type?: Database["public"]["Enums"]["mandate_type"]
          user_id?: string
        }
        Relationships: []
      }
      user_roles: {
        Row: {
          assigned_at: string
          assigned_by: string | null
          id: string
          role: Database["public"]["Enums"]["user_role"]
          user_id: string
        }
        Insert: {
          assigned_at?: string
          assigned_by?: string | null
          id?: string
          role: Database["public"]["Enums"]["user_role"]
          user_id: string
        }
        Update: {
          assigned_at?: string
          assigned_by?: string | null
          id?: string
          role?: Database["public"]["Enums"]["user_role"]
          user_id?: string
        }
        Relationships: []
      }
      webauthn_challenges: {
        Row: {
          challenge: string
          created_at: string | null
          email: string | null
          expires_at: string | null
          id: string
          type: string
          user_id: string | null
        }
        Insert: {
          challenge: string
          created_at?: string | null
          email?: string | null
          expires_at?: string | null
          id?: string
          type: string
          user_id?: string | null
        }
        Update: {
          challenge?: string
          created_at?: string | null
          email?: string | null
          expires_at?: string | null
          id?: string
          type?: string
          user_id?: string | null
        }
        Relationships: []
      }
    }
    Views: {
      categories: {
        Row: {
          id: string | null
          name: string | null
        }
        Relationships: []
      }
      news: {
        Row: {
          author_id: string | null
          category: string | null
          content: string | null
          created_at: string | null
          excerpt: string | null
          id: string | null
          image_url: string | null
          published: boolean | null
          published_at: string | null
          slug: string | null
          title: string | null
          updated_at: string | null
        }
        Insert: {
          author_id?: string | null
          category?: string | null
          content?: string | null
          created_at?: string | null
          excerpt?: string | null
          id?: string | null
          image_url?: string | null
          published?: boolean | null
          published_at?: string | null
          slug?: string | null
          title?: string | null
          updated_at?: string | null
        }
        Update: {
          author_id?: string | null
          category?: string | null
          content?: string | null
          created_at?: string | null
          excerpt?: string | null
          id?: string | null
          image_url?: string | null
          published?: boolean | null
          published_at?: string | null
          slug?: string | null
          title?: string | null
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "articles_author_id_fkey"
            columns: ["author_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Functions: {
      assign_role: {
        Args: {
          new_role: Database["public"]["Enums"]["user_role"]
          target_user_id: string
        }
        Returns: boolean
      }
      cleanup_expired_webauthn_challenges: { Args: never; Returns: undefined }
      cleanup_old_auth_logs: {
        Args: { days_to_keep?: number }
        Returns: undefined
      }
      cleanup_old_rate_limits: { Args: never; Returns: undefined }
      generate_access_key: { Args: never; Returns: string }
      get_survey_results: {
        Args: { p_survey_id: string }
        Returns: {
          option_id: string | null
          participant_count: number
          question_id: string
          total_count: number
        }[]
      }
      get_user_role: {
        Args: { _user_id: string }
        Returns: Database["public"]["Enums"]["user_role"]
      }
      has_any_role: {
        Args: {
          _roles: Database["public"]["Enums"]["user_role"][]
          _user_id: string
        }
        Returns: boolean
      }
      has_permission: {
        Args: {
          _permission: Database["public"]["Enums"]["permission_type"]
          _user_id: string
        }
        Returns: boolean
      }
      has_role: {
        Args: {
          _role: Database["public"]["Enums"]["user_role"]
          _user_id: string
        }
        Returns: boolean
      }
      pv_document_chunk_counts: {
        Args: never
        Returns: {
          chunks: number
          filename: string
        }[]
      }
      regenerate_unsubscribe_token: {
        Args: { subscriber_email: string }
        Returns: string
      }
      search_pv_documents: {
        Args: {
          match_count?: number
          match_threshold?: number
          query_text: string
        }
        Returns: {
          chunk_index: number
          content: string
          filename: string
          id: number
          similarity: number
        }[]
      }
      search_pv_documents_vector: {
        Args: {
          match_count?: number
          match_threshold?: number
          query_embedding: string
        }
        Returns: {
          chunk_index: number
          content: string
          filename: string
          id: number
          similarity: number
        }[]
      }
      search_pv_keywords: {
        Args: { match_count?: number; query_text: string }
        Returns: {
          chunk_index: number
          content: string
          filename: string
          id: number
          similarity: number
        }[]
      }
      update_app_config: {
        Args: { p_key: string; p_value: string }
        Returns: undefined
      }
    }
    Enums: {
      adhesion_status: "en_attente" | "validee" | "refusee" | "expiree"
      article_status: "brouillon" | "en_revision" | "approuve" | "publie"
      mandate_type: "delegue_syndical" | "titulaire_cse" | "membre_cssct"
      member_status: "actif" | "inactif" | "suspendu"
      permission_type:
        | "manage_users"
        | "manage_roles"
        | "manage_sections"
        | "manage_pages"
        | "manage_content"
        | "manage_popups"
        | "manage_themes"
        | "manage_shop"
        | "manage_droits"
        | "view_analytics"
        | "manage_formations"
        | "manage_adhesions"
        | "manage_emails"
        | "manage_articles"
        | "create_articles"
        | "edit_own_articles"
        | "publish_articles"
        | "manage_finances"
        | "view_financial_reports"
        | "manage_recettes_depenses"
      user_role:
        | "admin"
        | "representant"
        | "adherent"
        | "public"
        | "redacteur"
        | "tresorier"
        | "secretaire"
        | "visio"
        | "gestionnaire_documents"
        | "utilisateur_ia"
        | "gestionnaire_formation"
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
    Enums: {
      adhesion_status: ["en_attente", "validee", "refusee", "expiree"],
      article_status: ["brouillon", "en_revision", "approuve", "publie"],
      mandate_type: ["delegue_syndical", "titulaire_cse", "membre_cssct"],
      member_status: ["actif", "inactif", "suspendu"],
      permission_type: [
        "manage_users",
        "manage_roles",
        "manage_sections",
        "manage_pages",
        "manage_content",
        "manage_popups",
        "manage_themes",
        "manage_shop",
        "manage_droits",
        "view_analytics",
        "manage_formations",
        "manage_adhesions",
        "manage_emails",
        "manage_articles",
        "create_articles",
        "edit_own_articles",
        "publish_articles",
        "manage_finances",
        "view_financial_reports",
        "manage_recettes_depenses",
      ],
      user_role: [
        "admin",
        "representant",
        "adherent",
        "public",
        "redacteur",
        "tresorier",
        "secretaire",
        "visio",
        "gestionnaire_documents",
        "utilisateur_ia",
        "gestionnaire_formation",
      ],
    },
  },
} as const
