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
      ajustes_cierre: {
        Row: {
          bodega: string
          cantidad_anterior: number
          cantidad_final: number
          costo_u: number
          creado_por: string
          created_at: string
          estado_anterior: string
          id: string
          impacto_valor: number
          inventory_id: string
          lote_id: string
          material_type: Database["public"]["Enums"]["material_type"]
          motivo: string
          observacion: string | null
          referencia: string
          snapshot_anterior: NonNullable<Json>
          snapshot_posterior: NonNullable<Json>
          soporte: string
          ubicaciones: NonNullable<Json>
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          bodega: string
          cantidad_anterior: number
          cantidad_final: number
          costo_u: number
          creado_por: string
          created_at?: string
          estado_anterior: string
          id?: string
          impacto_valor: number
          inventory_id: string
          lote_id: string
          material_type: Database["public"]["Enums"]["material_type"]
          motivo: string
          observacion?: string | null
          referencia: string
          snapshot_anterior: NonNullable<Json>
          snapshot_posterior: NonNullable<Json>
          soporte: string
          ubicaciones: NonNullable<Json>
          updated_at?: string
        }
        Update: {
          bodega?: string
          cantidad_anterior?: number
          cantidad_final?: number
          costo_u?: number
          creado_por?: string
          created_at?: string
          estado_anterior?: string
          id?: string
          impacto_valor?: number
          inventory_id?: string
          lote_id?: string
          material_type?: Database["public"]["Enums"]["material_type"]
          motivo?: string
          observacion?: string | null
          referencia?: string
          snapshot_anterior?: NonNullable<Json>
          snapshot_posterior?: NonNullable<Json>
          soporte?: string
          ubicaciones?: NonNullable<Json>
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "ajustes_cierre_inventory_id_fkey"
            columns: ["inventory_id"]
            isOneToOne: false
            referencedRelation: "inventories"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ajustes_cierre_lote_id_fkey"
            columns: ["lote_id"]
            isOneToOne: false
            referencedRelation: "ajustes_cierre_lotes"
            referencedColumns: ["id"]
          },
        ]
      }
      ajustes_cierre_lotes: {
        Row: {
          aplicadas: number
          creado_por: string
          created_at: string
          estado: string
          id: string
          inventory_id: string
          motivo_reversion: string | null
          nombre_archivo: string
          revertido_at: string | null
          revertido_por: string | null
          total_filas: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          aplicadas?: number
          creado_por: string
          created_at?: string
          estado?: string
          id?: string
          inventory_id: string
          motivo_reversion?: string | null
          nombre_archivo: string
          revertido_at?: string | null
          revertido_por?: string | null
          total_filas: number
          updated_at?: string
        }
        Update: {
          aplicadas?: number
          creado_por?: string
          created_at?: string
          estado?: string
          id?: string
          inventory_id?: string
          motivo_reversion?: string | null
          nombre_archivo?: string
          revertido_at?: string | null
          revertido_por?: string | null
          total_filas?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "ajustes_cierre_lotes_inventory_id_fkey"
            columns: ["inventory_id"]
            isOneToOne: false
            referencedRelation: "inventories"
            referencedColumns: ["id"]
          },
        ]
      }
      audit_logs: {
        Row: {
          action_type: string
          created_at: string | null
          id: string
          master_reference: string
          new_data: Json | null
          old_data: Json | null
          round_number: number | null
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          action_type: string
          created_at?: string | null
          id?: string
          master_reference: string
          new_data?: Json | null
          old_data?: Json | null
          round_number?: number | null
          user_id?: string | null
        }
        Update: {
          action_type?: string
          created_at?: string | null
          id?: string
          master_reference?: string
          new_data?: Json | null
          old_data?: Json | null
          round_number?: number | null
          user_id?: string | null
        }
        Relationships: []
      }
      conteos_proveedor: {
        Row: {
          cantidad: number
          creado_por: string
          created_at: string
          id: string
          inventory_id: string
          proveedor: string
          referencia: string
          soporte: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          cantidad: number
          creado_por: string
          created_at?: string
          id?: string
          inventory_id: string
          proveedor: string
          referencia: string
          soporte?: string | null
          updated_at?: string
        }
        Update: {
          cantidad?: number
          creado_por?: string
          created_at?: string
          id?: string
          inventory_id?: string
          proveedor?: string
          referencia?: string
          soporte?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "conteos_proveedor_inventory_id_fkey"
            columns: ["inventory_id"]
            isOneToOne: false
            referencedRelation: "inventories"
            referencedColumns: ["id"]
          },
        ]
      }
      cost_update_history: {
        Row: {
          batch_id: string
          costo_t_anterior: number | null
          costo_t_nuevo: number
          costo_u_anterior: number | null
          costo_u_nuevo: number
          created_at: string
          file_name: string | null
          id: string
          inventory_id: string
          material_type: Database["public"]["Enums"]["material_type"]
          referencia: string
          updated_by: string
        }
        ComputedFields: never
        Insert: {
          batch_id: string
          costo_t_anterior?: number | null
          costo_t_nuevo: number
          costo_u_anterior?: number | null
          costo_u_nuevo: number
          created_at?: string
          file_name?: string | null
          id?: string
          inventory_id: string
          material_type: Database["public"]["Enums"]["material_type"]
          referencia: string
          updated_by: string
        }
        Update: {
          batch_id?: string
          costo_t_anterior?: number | null
          costo_t_nuevo?: number
          costo_u_anterior?: number | null
          costo_u_nuevo?: number
          created_at?: string
          file_name?: string | null
          id?: string
          inventory_id?: string
          material_type?: Database["public"]["Enums"]["material_type"]
          referencia?: string
          updated_by?: string
        }
        Relationships: [
          {
            foreignKeyName: "cost_update_history_inventory_id_fkey"
            columns: ["inventory_id"]
            isOneToOne: false
            referencedRelation: "inventories"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cost_update_history_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      depuracion_ubicaciones: {
        Row: {
          bodega: string
          clave: string
          costo_u: number
          created_at: string
          decision: string
          estado_anterior: string | null
          ganadora_id: string
          id: string
          impacto_unidades: number
          impacto_valor: number
          inventory_id: string
          location_name: string | null
          lote_id: string
          orden: number
          referencia: string
          snapshot_anterior: NonNullable<Json>
          snapshot_posterior: NonNullable<Json>
          total_antes: number
          total_despues: number
          ubicaciones: string[]
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          bodega: string
          clave: string
          costo_u?: number
          created_at?: string
          decision: string
          estado_anterior?: string | null
          ganadora_id: string
          id?: string
          impacto_unidades?: number
          impacto_valor?: number
          inventory_id: string
          location_name?: string | null
          lote_id: string
          orden: number
          referencia: string
          snapshot_anterior: NonNullable<Json>
          snapshot_posterior?: NonNullable<Json>
          total_antes?: number
          total_despues?: number
          ubicaciones: string[]
          updated_at?: string
        }
        Update: {
          bodega?: string
          clave?: string
          costo_u?: number
          created_at?: string
          decision?: string
          estado_anterior?: string | null
          ganadora_id?: string
          id?: string
          impacto_unidades?: number
          impacto_valor?: number
          inventory_id?: string
          location_name?: string | null
          lote_id?: string
          orden?: number
          referencia?: string
          snapshot_anterior?: NonNullable<Json>
          snapshot_posterior?: NonNullable<Json>
          total_antes?: number
          total_despues?: number
          ubicaciones?: string[]
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "depuracion_ubicaciones_inventory_id_fkey"
            columns: ["inventory_id"]
            isOneToOne: false
            referencedRelation: "inventories"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "depuracion_ubicaciones_lote_id_fkey"
            columns: ["lote_id"]
            isOneToOne: false
            referencedRelation: "depuracion_ubicaciones_lotes"
            referencedColumns: ["id"]
          },
        ]
      }
      depuracion_ubicaciones_lotes: {
        Row: {
          creado_por: string
          created_at: string
          estado: string
          id: string
          inventory_id: string
          motivo_reversion: string | null
          revertido_at: string | null
          revertido_por: string | null
          total_grupos: number
          ubicaciones_desactivadas: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          creado_por: string
          created_at?: string
          estado?: string
          id?: string
          inventory_id: string
          motivo_reversion?: string | null
          revertido_at?: string | null
          revertido_por?: string | null
          total_grupos?: number
          ubicaciones_desactivadas?: number
          updated_at?: string
        }
        Update: {
          creado_por?: string
          created_at?: string
          estado?: string
          id?: string
          inventory_id?: string
          motivo_reversion?: string | null
          revertido_at?: string | null
          revertido_por?: string | null
          total_grupos?: number
          ubicaciones_desactivadas?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "depuracion_ubicaciones_lotes_inventory_id_fkey"
            columns: ["inventory_id"]
            isOneToOne: false
            referencedRelation: "inventories"
            referencedColumns: ["id"]
          },
        ]
      }
      erp_carga_detalle: {
        Row: {
          campo: string
          carga_id: string
          created_at: string
          familia: string | null
          id: number
          insertada: boolean
          proveedor_id: string | null
          referencia: string
          tabla: string
          updated_at: string
          valor_anterior: Json | null
          valor_nuevo: Json | null
        }
        ComputedFields: never
        Insert: {
          campo: string
          carga_id: string
          created_at?: string
          familia?: string | null
          id?: never
          insertada?: boolean
          proveedor_id?: string | null
          referencia: string
          tabla: string
          updated_at?: string
          valor_anterior?: Json | null
          valor_nuevo?: Json | null
        }
        Update: {
          campo?: string
          carga_id?: string
          created_at?: string
          familia?: string | null
          id?: never
          insertada?: boolean
          proveedor_id?: string | null
          referencia?: string
          tabla?: string
          updated_at?: string
          valor_anterior?: Json | null
          valor_nuevo?: Json | null
        }
        Relationships: [
          {
            foreignKeyName: "erp_carga_detalle_carga_id_fkey"
            columns: ["carga_id"]
            isOneToOne: false
            referencedRelation: "erp_cargas"
            referencedColumns: ["id"]
          },
        ]
      }
      erp_cargas: {
        Row: {
          archivo: string | null
          archivo_nombre: string | null
          cambios: number
          conciliacion: NonNullable<Json>
          creado_por: string
          created_at: string
          estado: string
          fecha_corte: string
          id: string
          inventory_id: string
          modo: string
          motivo_reversion: string | null
          revertido_at: string | null
          revertido_por: string | null
          totales: NonNullable<Json>
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          archivo?: string | null
          archivo_nombre?: string | null
          cambios?: number
          conciliacion?: NonNullable<Json>
          creado_por: string
          created_at?: string
          estado?: string
          fecha_corte: string
          id?: string
          inventory_id: string
          modo: string
          motivo_reversion?: string | null
          revertido_at?: string | null
          revertido_por?: string | null
          totales?: NonNullable<Json>
          updated_at?: string
        }
        Update: {
          archivo?: string | null
          archivo_nombre?: string | null
          cambios?: number
          conciliacion?: NonNullable<Json>
          creado_por?: string
          created_at?: string
          estado?: string
          fecha_corte?: string
          id?: string
          inventory_id?: string
          modo?: string
          motivo_reversion?: string | null
          revertido_at?: string | null
          revertido_por?: string | null
          totales?: NonNullable<Json>
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "erp_cargas_inventory_id_fkey"
            columns: ["inventory_id"]
            isOneToOne: false
            referencedRelation: "inventories"
            referencedColumns: ["id"]
          },
        ]
      }
      erp_saldos_excluidos: {
        Row: {
          carga_id: string
          created_at: string
          disponible: number
          id: string
          inventory_id: string
          motivo: string
          proveedor: string
          referencia: string
          reservada: number
          tipo: string | null
          total: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          carga_id: string
          created_at?: string
          disponible?: number
          id?: string
          inventory_id: string
          motivo: string
          proveedor: string
          referencia: string
          reservada?: number
          tipo?: string | null
          total?: number
          updated_at?: string
        }
        Update: {
          carga_id?: string
          created_at?: string
          disponible?: number
          id?: string
          inventory_id?: string
          motivo?: string
          proveedor?: string
          referencia?: string
          reservada?: number
          tipo?: string | null
          total?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "erp_saldos_excluidos_carga_id_fkey"
            columns: ["carga_id"]
            isOneToOne: false
            referencedRelation: "erp_cargas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "erp_saldos_excluidos_inventory_id_fkey"
            columns: ["inventory_id"]
            isOneToOne: false
            referencedRelation: "inventories"
            referencedColumns: ["id"]
          },
        ]
      }
      inventories: {
        Row: {
          created_at: string
          created_by: string | null
          fecha_cierre: string | null
          fecha_inicio: string
          id: string
          nombre: string
          regla_erp: number
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          fecha_cierre?: string | null
          fecha_inicio?: string
          id?: string
          nombre: string
          regla_erp?: number
          status?: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          fecha_cierre?: string | null
          fecha_inicio?: string
          id?: string
          nombre?: string
          regla_erp?: number
          status?: string
          updated_at?: string
        }
        Relationships: []
      }
      inventory_counts: {
        Row: {
          audit_round: number
          created_at: string | null
          id: string
          inventory_id: string
          location_id: string | null
          quantity_counted: number
          supervisor_id: string | null
          updated_at: string | null
        }
        ComputedFields: never
        Insert: {
          audit_round?: number
          created_at?: string | null
          id?: string
          inventory_id?: string
          location_id?: string | null
          quantity_counted: number
          supervisor_id?: string | null
          updated_at?: string | null
        }
        Update: {
          audit_round?: number
          created_at?: string | null
          id?: string
          inventory_id?: string
          location_id?: string | null
          quantity_counted?: number
          supervisor_id?: string | null
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "inventory_counts_inventory_id_fkey"
            columns: ["inventory_id"]
            isOneToOne: false
            referencedRelation: "inventories"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventory_counts_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventory_counts_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "locations_bodega_view"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventory_counts_supervisor_id_fkey"
            columns: ["supervisor_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      inventory_master: {
        Row: {
          assigned_admin_id: string | null
          audit_round: number | null
          audit_round_alm: number
          audit_round_pl: number
          cant_alm_mp: number | null
          cant_alm_pp: number | null
          cant_pld: number | null
          cant_plr: number | null
          cant_prov_d: number | null
          cant_prov_pp: number | null
          cant_prov_r: number | null
          cant_t_mp: number | null
          cant_total_erp: number | null
          cant_total_pp: number | null
          cant_za: number | null
          control: string | null
          costo_t: number | null
          costo_u_mp: number | null
          costo_u_pp: number | null
          count_history: Json | null
          creada_at: string | null
          creada_por: string | null
          created_at: string | null
          descripcion: string | null
          erp_ausente: boolean
          inventory_id: string
          material_type: Database["public"]["Enums"]["material_type"]
          mo_costo: number | null
          mp_costo: number | null
          origen: string | null
          referencia: string
          servicio: number | null
          status_alm: string
          status_pl: string
          status_slug: string | null
          updated_at: string | null
          erp__master_j: Json | null
        }
        ComputedFields: "erp__master_j"
        Insert: {
          assigned_admin_id?: string | null
          audit_round?: number | null
          audit_round_alm?: number
          audit_round_pl?: number
          cant_alm_mp?: number | null
          cant_alm_pp?: number | null
          cant_pld?: number | null
          cant_plr?: number | null
          cant_prov_d?: number | null
          cant_prov_pp?: number | null
          cant_prov_r?: number | null
          cant_t_mp?: number | null
          cant_total_erp?: never
          cant_total_pp?: number | null
          cant_za?: number | null
          control?: string | null
          costo_t?: number | null
          costo_u_mp?: number | null
          costo_u_pp?: number | null
          count_history?: Json | null
          creada_at?: string | null
          creada_por?: string | null
          created_at?: string | null
          descripcion?: string | null
          erp_ausente?: boolean
          inventory_id?: string
          material_type: Database["public"]["Enums"]["material_type"]
          mo_costo?: number | null
          mp_costo?: number | null
          origen?: string | null
          referencia: string
          servicio?: number | null
          status_alm?: string
          status_pl?: string
          status_slug?: string | null
          updated_at?: string | null
        }
        Update: {
          assigned_admin_id?: string | null
          audit_round?: number | null
          audit_round_alm?: number
          audit_round_pl?: number
          cant_alm_mp?: number | null
          cant_alm_pp?: number | null
          cant_pld?: number | null
          cant_plr?: number | null
          cant_prov_d?: number | null
          cant_prov_pp?: number | null
          cant_prov_r?: number | null
          cant_t_mp?: number | null
          cant_total_erp?: never
          cant_total_pp?: number | null
          cant_za?: number | null
          control?: string | null
          costo_t?: number | null
          costo_u_mp?: number | null
          costo_u_pp?: number | null
          count_history?: Json | null
          creada_at?: string | null
          creada_por?: string | null
          created_at?: string | null
          descripcion?: string | null
          erp_ausente?: boolean
          inventory_id?: string
          material_type?: Database["public"]["Enums"]["material_type"]
          mo_costo?: number | null
          mp_costo?: number | null
          origen?: string | null
          referencia?: string
          servicio?: number | null
          status_alm?: string
          status_pl?: string
          status_slug?: string | null
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "inventory_master_inventory_id_fkey"
            columns: ["inventory_id"]
            isOneToOne: false
            referencedRelation: "inventories"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventory_master_status_slug_fkey"
            columns: ["status_slug"]
            isOneToOne: false
            referencedRelation: "task_statuses"
            referencedColumns: ["slug"]
          },
        ]
      }
      locations: {
        Row: {
          activo: boolean
          assigned_admin_id: string | null
          assigned_supervisor_id: string | null
          created_at: string | null
          discovered_at_round: number | null
          id: string
          inventory_id: string
          lio_conteo: number | null
          location_detail: string | null
          location_name: string | null
          master_reference: string
          metodo_conteo: string | null
          observaciones: string | null
          punto_referencia: string | null
          status_c1: string | null
          status_c2: string | null
          status_c3: string | null
          status_c4: string | null
          subcategoria: string | null
          terminado: boolean
          updated_at: string | null
          validated_at_round: number | null
          validated_quantity: number | null
        }
        ComputedFields: never
        Insert: {
          activo?: boolean
          assigned_admin_id?: string | null
          assigned_supervisor_id?: string | null
          created_at?: string | null
          discovered_at_round?: number | null
          id?: string
          inventory_id?: string
          lio_conteo?: number | null
          location_detail?: string | null
          location_name?: string | null
          master_reference: string
          metodo_conteo?: string | null
          observaciones?: string | null
          punto_referencia?: string | null
          status_c1?: string | null
          status_c2?: string | null
          status_c3?: string | null
          status_c4?: string | null
          subcategoria?: string | null
          terminado?: boolean
          updated_at?: string | null
          validated_at_round?: number | null
          validated_quantity?: number | null
        }
        Update: {
          activo?: boolean
          assigned_admin_id?: string | null
          assigned_supervisor_id?: string | null
          created_at?: string | null
          discovered_at_round?: number | null
          id?: string
          inventory_id?: string
          lio_conteo?: number | null
          location_detail?: string | null
          location_name?: string | null
          master_reference?: string
          metodo_conteo?: string | null
          observaciones?: string | null
          punto_referencia?: string | null
          status_c1?: string | null
          status_c2?: string | null
          status_c3?: string | null
          status_c4?: string | null
          subcategoria?: string | null
          terminado?: boolean
          updated_at?: string | null
          validated_at_round?: number | null
          validated_quantity?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "count_tasks_assigned_admin_id_fkey"
            columns: ["assigned_admin_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "locations_inventory_id_fkey"
            columns: ["inventory_id"]
            isOneToOne: false
            referencedRelation: "inventories"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "locations_master_reference_fkey"
            columns: ["inventory_id", "master_reference"]
            isOneToOne: false
            referencedRelation: "inventory_master"
            referencedColumns: ["inventory_id", "referencia"]
          },
        ]
      }
      profiles: {
        Row: {
          created_at: string | null
          email: string | null
          full_name: string | null
          id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          email?: string | null
          full_name?: string | null
          id: string
        }
        Update: {
          created_at?: string | null
          email?: string | null
          full_name?: string | null
          id?: string
        }
        Relationships: []
      }
      prov_asignaciones: {
        Row: {
          created_at: string
          id: string
          proveedor_id: string
          supervisor_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          proveedor_id: string
          supervisor_id: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          id?: string
          proveedor_id?: string
          supervisor_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "prov_asignaciones_proveedor_id_fkey"
            columns: ["proveedor_id"]
            isOneToOne: false
            referencedRelation: "proveedores"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "prov_asignaciones_supervisor_id_fkey"
            columns: ["supervisor_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      prov_conteos: {
        Row: {
          cantidad: number
          created_at: string
          id: string
          observacion: string | null
          prov_inventario_id: string
          registrado_por: string | null
          ronda: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          cantidad: number
          created_at?: string
          id?: string
          observacion?: string | null
          prov_inventario_id: string
          registrado_por?: string | null
          ronda: number
          updated_at?: string
        }
        Update: {
          cantidad?: number
          created_at?: string
          id?: string
          observacion?: string | null
          prov_inventario_id?: string
          registrado_por?: string | null
          ronda?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "prov_conteos_prov_inventario_id_fkey"
            columns: ["prov_inventario_id"]
            isOneToOne: false
            referencedRelation: "prov_inventario"
            referencedColumns: ["id"]
          },
        ]
      }
      prov_excluidos: {
        Row: {
          created_at: string
          nombre: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          nombre: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          nombre?: string
          updated_at?: string
        }
        Relationships: []
      }
      prov_inventario: {
        Row: {
          audit_round: number
          created_at: string
          erp_ausente: boolean
          erp_disponible: number
          erp_reservada: number
          erp_total: number | null
          factor_um: number
          fecha_corte_erp: string | null
          fecha_saldos_nago: string | null
          id: string
          inventory_id: string
          material_type: Database["public"]["Enums"]["material_type"]
          origen: string
          proveedor_id: string
          referencia: string
          status: string
          um: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          audit_round?: number
          created_at?: string
          erp_ausente?: boolean
          erp_disponible?: number
          erp_reservada?: number
          erp_total?: never
          factor_um?: number
          fecha_corte_erp?: string | null
          fecha_saldos_nago?: string | null
          id?: string
          inventory_id: string
          material_type: Database["public"]["Enums"]["material_type"]
          origen?: string
          proveedor_id: string
          referencia: string
          status?: string
          um?: string | null
          updated_at?: string
        }
        Update: {
          audit_round?: number
          created_at?: string
          erp_ausente?: boolean
          erp_disponible?: number
          erp_reservada?: number
          erp_total?: never
          factor_um?: number
          fecha_corte_erp?: string | null
          fecha_saldos_nago?: string | null
          id?: string
          inventory_id?: string
          material_type?: Database["public"]["Enums"]["material_type"]
          origen?: string
          proveedor_id?: string
          referencia?: string
          status?: string
          um?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "prov_inventario_inventory_id_fkey"
            columns: ["inventory_id"]
            isOneToOne: false
            referencedRelation: "inventories"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "prov_inventario_proveedor_id_fkey"
            columns: ["proveedor_id"]
            isOneToOne: false
            referencedRelation: "proveedores"
            referencedColumns: ["id"]
          },
        ]
      }
      prov_sesiones: {
        Row: {
          archivo_soporte: string | null
          creado_por: string | null
          created_at: string
          delegado_proveedor: string | null
          delegado_tercol: string | null
          fecha_corte: string
          fecha_inventario: string | null
          hora_fin: string | null
          hora_inicio: string | null
          id: string
          inventory_id: string
          proveedor_id: string
          tipo_inventario: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          archivo_soporte?: string | null
          creado_por?: string | null
          created_at?: string
          delegado_proveedor?: string | null
          delegado_tercol?: string | null
          fecha_corte: string
          fecha_inventario?: string | null
          hora_fin?: string | null
          hora_inicio?: string | null
          id?: string
          inventory_id: string
          proveedor_id: string
          tipo_inventario?: string | null
          updated_at?: string
        }
        Update: {
          archivo_soporte?: string | null
          creado_por?: string | null
          created_at?: string
          delegado_proveedor?: string | null
          delegado_tercol?: string | null
          fecha_corte?: string
          fecha_inventario?: string | null
          hora_fin?: string | null
          hora_inicio?: string | null
          id?: string
          inventory_id?: string
          proveedor_id?: string
          tipo_inventario?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "prov_sesiones_inventory_id_fkey"
            columns: ["inventory_id"]
            isOneToOne: false
            referencedRelation: "inventories"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "prov_sesiones_proveedor_id_fkey"
            columns: ["proveedor_id"]
            isOneToOne: false
            referencedRelation: "proveedores"
            referencedColumns: ["id"]
          },
        ]
      }
      prov_validado: {
        Row: {
          cantidad: number
          created_at: string
          id: string
          motivo: string
          prov_inventario_id: string
          ronda: number | null
          soporte: string | null
          soporte_archivo: string | null
          updated_at: string
          validado_por: string | null
        }
        ComputedFields: never
        Insert: {
          cantidad: number
          created_at?: string
          id?: string
          motivo: string
          prov_inventario_id: string
          ronda?: number | null
          soporte?: string | null
          soporte_archivo?: string | null
          updated_at?: string
          validado_por?: string | null
        }
        Update: {
          cantidad?: number
          created_at?: string
          id?: string
          motivo?: string
          prov_inventario_id?: string
          ronda?: number | null
          soporte?: string | null
          soporte_archivo?: string | null
          updated_at?: string
          validado_por?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "prov_validado_prov_inventario_id_fkey"
            columns: ["prov_inventario_id"]
            isOneToOne: true
            referencedRelation: "prov_inventario"
            referencedColumns: ["id"]
          },
        ]
      }
      proveedores: {
        Row: {
          activo: boolean
          alias: string[]
          codigo_erp: string
          created_at: string
          id: string
          nombre: string
          tipo: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          activo?: boolean
          alias?: string[]
          codigo_erp: string
          created_at?: string
          id?: string
          nombre: string
          tipo?: string
          updated_at?: string
        }
        Update: {
          activo?: boolean
          alias?: string[]
          codigo_erp?: string
          created_at?: string
          id?: string
          nombre?: string
          tipo?: string
          updated_at?: string
        }
        Relationships: []
      }
      pt_counts: {
        Row: {
          audit_round: number
          created_at: string
          id: string
          inventory_id: string
          location_id: string
          quantity_counted: number
          supervisor_id: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          audit_round?: number
          created_at?: string
          id?: string
          inventory_id?: string
          location_id: string
          quantity_counted: number
          supervisor_id?: string | null
          updated_at?: string
        }
        Update: {
          audit_round?: number
          created_at?: string
          id?: string
          inventory_id?: string
          location_id?: string
          quantity_counted?: number
          supervisor_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "pt_counts_inventory_id_fkey"
            columns: ["inventory_id"]
            isOneToOne: false
            referencedRelation: "inventories"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pt_counts_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "pt_locations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pt_counts_supervisor_id_fkey"
            columns: ["supervisor_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      pt_floor_assignments: {
        Row: {
          created_at: string
          id: string
          inventory_id: string
          piso: string
          supervisor_id: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          inventory_id?: string
          piso: string
          supervisor_id?: string | null
          updated_at?: string
        }
        Update: {
          created_at?: string
          id?: string
          inventory_id?: string
          piso?: string
          supervisor_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "pt_floor_assignments_inventory_id_fkey"
            columns: ["inventory_id"]
            isOneToOne: false
            referencedRelation: "inventories"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pt_floor_assignments_supervisor_id_fkey"
            columns: ["supervisor_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      pt_locations: {
        Row: {
          activo: boolean
          assigned_supervisor_id: string | null
          created_at: string
          discovered_at_round: number
          id: string
          inventory_id: string
          linea: string | null
          orden: number | null
          piso: string
          prodc: string | null
          referencia: string
          status_c1: string
          status_c2: string
          status_c3: string
          status_c4: string
          terminado: boolean
          ubic: string | null
          ue: number | null
          updated_at: string
          validated_at_round: number | null
          validated_quantity: number | null
        }
        ComputedFields: never
        Insert: {
          activo?: boolean
          assigned_supervisor_id?: string | null
          created_at?: string
          discovered_at_round?: number
          id?: string
          inventory_id?: string
          linea?: string | null
          orden?: number | null
          piso: string
          prodc?: string | null
          referencia: string
          status_c1?: string
          status_c2?: string
          status_c3?: string
          status_c4?: string
          terminado?: boolean
          ubic?: string | null
          ue?: number | null
          updated_at?: string
          validated_at_round?: number | null
          validated_quantity?: number | null
        }
        Update: {
          activo?: boolean
          assigned_supervisor_id?: string | null
          created_at?: string
          discovered_at_round?: number
          id?: string
          inventory_id?: string
          linea?: string | null
          orden?: number | null
          piso?: string
          prodc?: string | null
          referencia?: string
          status_c1?: string
          status_c2?: string
          status_c3?: string
          status_c4?: string
          terminado?: boolean
          ubic?: string | null
          ue?: number | null
          updated_at?: string
          validated_at_round?: number | null
          validated_quantity?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "pt_locations_assigned_supervisor_id_fkey"
            columns: ["assigned_supervisor_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pt_locations_inventory_id_fkey"
            columns: ["inventory_id"]
            isOneToOne: false
            referencedRelation: "inventories"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pt_locations_master_fk"
            columns: ["inventory_id", "referencia"]
            isOneToOne: false
            referencedRelation: "pt_master"
            referencedColumns: ["inventory_id", "referencia"]
          },
        ]
      }
      pt_master: {
        Row: {
          audit_round: number
          cant_erp: number
          count_history: NonNullable<Json>
          creada_at: string | null
          creada_por: string | null
          created_at: string
          descripcion: string | null
          erp_ausente: boolean
          id: string
          inventory_id: string
          origen: string | null
          referencia: string
          status_slug: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          audit_round?: number
          cant_erp?: number
          count_history?: NonNullable<Json>
          creada_at?: string | null
          creada_por?: string | null
          created_at?: string
          descripcion?: string | null
          erp_ausente?: boolean
          id?: string
          inventory_id?: string
          origen?: string | null
          referencia: string
          status_slug?: string
          updated_at?: string
        }
        Update: {
          audit_round?: number
          cant_erp?: number
          count_history?: NonNullable<Json>
          creada_at?: string | null
          creada_por?: string | null
          created_at?: string
          descripcion?: string | null
          erp_ausente?: boolean
          id?: string
          inventory_id?: string
          origen?: string | null
          referencia?: string
          status_slug?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "pt_master_inventory_id_fkey"
            columns: ["inventory_id"]
            isOneToOne: false
            referencedRelation: "inventories"
            referencedColumns: ["id"]
          },
        ]
      }
      pt_validated_counts: {
        Row: {
          audit_round: number
          created_at: string
          id: string
          inventory_id: string
          location_id: string
          reason: string
          referencia: string
          updated_at: string
          validated_by: string | null
          validated_quantity: number
        }
        ComputedFields: never
        Insert: {
          audit_round: number
          created_at?: string
          id?: string
          inventory_id: string
          location_id: string
          reason: string
          referencia: string
          updated_at?: string
          validated_by?: string | null
          validated_quantity?: number
        }
        Update: {
          audit_round?: number
          created_at?: string
          id?: string
          inventory_id?: string
          location_id?: string
          reason?: string
          referencia?: string
          updated_at?: string
          validated_by?: string | null
          validated_quantity?: number
        }
        Relationships: [
          {
            foreignKeyName: "pt_validated_counts_inventory_id_fkey"
            columns: ["inventory_id"]
            isOneToOne: false
            referencedRelation: "inventories"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pt_validated_counts_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "pt_locations"
            referencedColumns: ["id"]
          },
        ]
      }
      puntos_conteo: {
        Row: {
          activo: boolean
          bodega_fisica: string
          created_at: string
          id: string
          punto: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          activo?: boolean
          bodega_fisica: string
          created_at?: string
          id?: string
          punto?: string
          updated_at?: string
        }
        Update: {
          activo?: boolean
          bodega_fisica?: string
          created_at?: string
          id?: string
          punto?: string
          updated_at?: string
        }
        Relationships: []
      }
      referencia_alias: {
        Row: {
          alias: string
          creado_por: string | null
          created_at: string
          familia: string | null
          id: string
          referencia: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          alias: string
          creado_por?: string | null
          created_at?: string
          familia?: string | null
          id?: string
          referencia: string
          updated_at?: string
        }
        Update: {
          alias?: string
          creado_por?: string | null
          created_at?: string
          familia?: string | null
          id?: string
          referencia?: string
          updated_at?: string
        }
        Relationships: []
      }
      simulacion_items: {
        Row: {
          created_at: string
          datos: Json | null
          id: number
          item_id: string | null
          lote_id: string
          referencia: string | null
          tipo: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          datos?: Json | null
          id?: never
          item_id?: string | null
          lote_id: string
          referencia?: string | null
          tipo: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          datos?: Json | null
          id?: never
          item_id?: string | null
          lote_id?: string
          referencia?: string | null
          tipo?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "simulacion_items_lote_id_fkey"
            columns: ["lote_id"]
            isOneToOne: false
            referencedRelation: "simulacion_lotes"
            referencedColumns: ["id"]
          },
        ]
      }
      simulacion_lotes: {
        Row: {
          borrado_at: string | null
          borrado_por: string | null
          creado_por: string
          created_at: string
          estado: string
          id: string
          inventory_id: string
          resumen: NonNullable<Json>
          semilla: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          borrado_at?: string | null
          borrado_por?: string | null
          creado_por: string
          created_at?: string
          estado?: string
          id?: string
          inventory_id: string
          resumen?: NonNullable<Json>
          semilla: number
          updated_at?: string
        }
        Update: {
          borrado_at?: string | null
          borrado_por?: string | null
          creado_por?: string
          created_at?: string
          estado?: string
          id?: string
          inventory_id?: string
          resumen?: NonNullable<Json>
          semilla?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "simulacion_lotes_inventory_id_fkey"
            columns: ["inventory_id"]
            isOneToOne: false
            referencedRelation: "inventories"
            referencedColumns: ["id"]
          },
        ]
      }
      task_statuses: {
        Row: {
          is_final: boolean | null
          label: string
          slug: string
        }
        ComputedFields: never
        Insert: {
          is_final?: boolean | null
          label: string
          slug: string
        }
        Update: {
          is_final?: boolean | null
          label?: string
          slug?: string
        }
        Relationships: []
      }
      user_roles: {
        Row: {
          created_at: string | null
          id: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          id?: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Update: {
          created_at?: string | null
          id?: string
          role?: Database["public"]["Enums"]["app_role"]
          user_id?: string
        }
        Relationships: []
      }
      validated_counts: {
        Row: {
          audit_round: number
          created_at: string
          id: string
          inventory_id: string
          location_id: string
          master_reference: string
          reason: string
          updated_at: string
          validated_by: string | null
          validated_quantity: number
        }
        ComputedFields: never
        Insert: {
          audit_round: number
          created_at?: string
          id?: string
          inventory_id: string
          location_id: string
          master_reference: string
          reason: string
          updated_at?: string
          validated_by?: string | null
          validated_quantity?: number
        }
        Update: {
          audit_round?: number
          created_at?: string
          id?: string
          inventory_id?: string
          location_id?: string
          master_reference?: string
          reason?: string
          updated_at?: string
          validated_by?: string | null
          validated_quantity?: number
        }
        Relationships: [
          {
            foreignKeyName: "validated_counts_inventory_fk"
            columns: ["inventory_id"]
            isOneToOne: false
            referencedRelation: "inventories"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "validated_counts_location_fk"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "validated_counts_location_fk"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "locations_bodega_view"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      locations_bodega_view: {
        Row: {
          activo: boolean | null
          assigned_admin_id: string | null
          assigned_supervisor_id: string | null
          bodega: string | null
          bodega_erp: number | null
          bodega_round: number | null
          bodega_status: string | null
          cant_total_erp: number | null
          control: string | null
          created_at: string | null
          discovered_at_round: number | null
          id: string | null
          inventory_id: string | null
          lio_conteo: number | null
          location_detail: string | null
          location_name: string | null
          master_reference: string | null
          material_type: Database["public"]["Enums"]["material_type"] | null
          metodo_conteo: string | null
          observaciones: string | null
          punto_referencia: string | null
          status_c1: string | null
          status_c2: string | null
          status_c3: string | null
          status_c4: string | null
          subcategoria: string | null
          terminado: boolean | null
          updated_at: string | null
          validated_at_round: number | null
          validated_quantity: number | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "count_tasks_assigned_admin_id_fkey"
            columns: ["assigned_admin_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "locations_inventory_id_fkey"
            columns: ["inventory_id"]
            isOneToOne: false
            referencedRelation: "inventories"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "locations_master_reference_fkey"
            columns: ["inventory_id", "master_reference"]
            isOneToOne: false
            referencedRelation: "inventory_master"
            referencedColumns: ["inventory_id", "referencia"]
          },
        ]
      }
    }
    Functions: {
      a_montar_control: {
        Args: { _ambito: string; _inventory_id: string }
        Returns: {
          bloqueantes: number
          cerrados_forzados: number
          filas_maestra: number
          filas_mp: number
          filas_pp: number
          filas_proveedores: number
          fuente_proveedores: string
          total_almacen: number
          total_planta: number
          total_proveedores: number
          total_unidades: number
        }[]
      }
      a_montar_fuente_proveedores: {
        Args: { _inventory_id: string }
        Returns: string
      }
      a_montar_mp_pp: {
        Args: { _inventory_id: string }
        Returns: {
          cant_almacen: number
          cant_planta: number
          familia: string
          forzado: boolean
          referencia: string
        }[]
      }
      a_montar_pendientes: {
        Args: { _ambito: string; _inventory_id: string }
        Returns: {
          bodega: string
          estado: string
          familia: string
          proveedor: string
          referencia: string
          ronda: number
          ubicaciones_sin_conteo: number
        }[]
      }
      a_montar_proveedores: {
        Args: { _inventory_id: string }
        Returns: {
          cantidad: number
          estado: string
          familia: string
          fuente: string
          proveedor: string
          referencia: string
        }[]
      }
      a_montar_pt: {
        Args: { _inventory_id: string }
        Returns: {
          cantidad: number
          forzado: boolean
          referencia: string
        }[]
      }
      actualizar_ubicacion_desde_importacion: {
        Args: { _datos: Json; _location_id: string }
        Returns: Json
      }
      admin_can_access_reference:
        | { Args: { _reference: string; _user_id: string }; Returns: boolean }
        | {
            Args: {
              _inventory_id?: string
              _reference: string
              _user_id: string
            }
            Returns: boolean
          }
      ajuste_cierre_snapshot: {
        Args: { _bod: string; _inv: string; _ref: string }
        Returns: Json
      }
      ajustes_cierre_vigentes: {
        Args: { _inventory_id: string }
        Returns: {
          bodega: string
          cantidad_anterior: number
          cantidad_final: number
          costo_u: number
          creado_por: string
          created_at: string
          estado_anterior: string
          id: string
          impacto_valor: number
          inventory_id: string
          lote_id: string
          material_type: Database["public"]["Enums"]["material_type"]
          motivo: string
          observacion: string | null
          referencia: string
          snapshot_anterior: NonNullable<Json>
          snapshot_posterior: NonNullable<Json>
          soporte: string
          ubicaciones: NonNullable<Json>
          updated_at: string
        }[]
        SetofOptions: {
          from: "*"
          to: "ajustes_cierre"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      aplicar_ajustes_cierre: {
        Args: { _filas: Json; _inventory_id: string; _nombre_archivo: string }
        Returns: Json
      }
      auto_close_c4: {
        Args: {
          _bodega: string
          _inv: string
          _reference: string
          _user: string
        }
        Returns: Json
      }
      buscar_ubicacion_existente: {
        Args: {
          _bodega: string
          _inventory_id: string
          _location_name: string
          _referencia: string
          _round?: number
        }
        Returns: Json
      }
      crear_referencia_pt_y_ubicacion: {
        Args: {
          _cantidad: number
          _confirmar_nueva?: boolean
          _descripcion: string
          _inventory_id: string
          _linea: string
          _piso: string
          _prodc: string
          _referencia: string
          _ubic: string
          _ue: number
        }
        Returns: Json
      }
      crear_referencia_y_ubicacion: {
        Args: {
          _bodega: string
          _cantidad: number
          _confirmar_nueva?: boolean
          _descripcion: string
          _familia: string
          _inventory_id: string
          _punto: string
          _referencia: string
          _round?: number
          _ubicacion: string
        }
        Returns: Json
      }
      depuracion_snapshot: {
        Args: { _bod: string; _ids: string[]; _inv: string; _ref: string }
        Returns: Json
      }
      depurar_ubicaciones_duplicadas: {
        Args: { _decisiones: Json; _inventory_id: string }
        Returns: Json
      }
      en_modo_ver_como: { Args: Record<PropertyKey, never>; Returns: boolean }
      erp__master_j: {
        Args: {
          m: Omit<
            Database["public"]["Tables"]["inventory_master"]["Row"],
            Database["public"]["Tables"]["inventory_master"]["ComputedFields"]
          >
        }
        Returns: Json
      }
      erp__master_set: {
        Args: { _inv: string; _j: Json; _ref: string }
        Returns: undefined
      }
      erp_bodega: {
        Args: {
          _bodega: string
          _cant_alm_mp: number
          _cant_alm_pp: number
          _cant_pld: number
          _cant_plr: number
          _material_type: Database["public"]["Enums"]["material_type"]
        }
        Returns: number
      }
      erp_bodega_ctl:
        | {
            Args: {
              _bodega: string
              _cant_alm_mp: number
              _cant_alm_pp: number
              _cant_pld: number
              _cant_plr: number
              _control: string
              _material_type: Database["public"]["Enums"]["material_type"]
            }
            Returns: number
          }
        | {
            Args: {
              _bodega: string
              _cant_alm_mp: number
              _cant_alm_pp: number
              _cant_pld: number
              _cant_plr: number
              _control: string
              _material_type: Database["public"]["Enums"]["material_type"]
              _regla: number
            }
            Returns: number
          }
      erp_carga_aplicar: {
        Args: {
          _archivo: string
          _archivo_nombre: string
          _conciliacion: Json
          _confirmacion: string
          _datos: Json
          _fecha_corte: string
          _inventory_id: string
          _modo: string
          _nuevo: Json
          _resoluciones: Json
        }
        Returns: Json
      }
      erp_carga_previsualizar: {
        Args: { _inventory_id: string; _proveedores: Json; _referencias: Json }
        Returns: Json
      }
      erp_carga_revalidar: { Args: { _carga_id: string }; Returns: Json }
      erp_carga_revertir: {
        Args: { _carga_id: string; _motivo: string }
        Returns: Json
      }
      es_lider_proveedores: { Args: { _user_id: string }; Returns: boolean }
      fusionar_referencia_creada: {
        Args: {
          _inventory_id: string
          _referencia_destino: string
          _referencia_nueva: string
        }
        Returns: Json
      }
      fusionar_referencia_pt_creada: {
        Args: {
          _inventory_id: string
          _referencia_destino: string
          _referencia_nueva: string
        }
        Returns: Json
      }
      get_active_inventory: {
        Args: Record<PropertyKey, never>
        Returns: string
      }
      get_bodega_admin: { Args: { _bodega: string }; Returns: string }
      get_filter_options:
        | { Args: { _material_type?: string }; Returns: Json }
        | {
            Args: { _inventory_id?: string; _material_type?: string }
            Returns: Json
          }
      get_user_role: {
        Args: { _user_id: string }
        Returns: Database["public"]["Enums"]["app_role"]
      }
      has_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"]
          _user_id: string
        }
        Returns: boolean
      }
      importar_conteos_proveedor: {
        Args: { _filas: Json; _inventory_id: string }
        Returns: number
      }
      is_any_admin: { Args: { _user_id: string }; Returns: boolean }
      is_location_validated: {
        Args: { _location_id: string }
        Returns: boolean
      }
      is_superadmin: { Args: { _user_id: string }; Returns: boolean }
      is_viewer: { Args: { _user_id: string }; Returns: boolean }
      location_bodega: { Args: { _assigned_admin_id: string }; Returns: string }
      mover_punto_referencia: {
        Args: { _location_id: string; _punto: string }
        Returns: Json
      }
      normalize_location_name: { Args: { _n: string }; Returns: string }
      previsualizar_ajustes_cierre: {
        Args: { _filas: Json; _inventory_id: string }
        Returns: Json
      }
      prov__crear_referencia: {
        Args: {
          _descripcion: string
          _familia: string
          _inventory_id: string
          _referencia: string
          _uid: string
        }
        Returns: string
      }
      prov__estado: { Args: { _id: string }; Returns: Json }
      prov__exigir_abierto: {
        Args: { _inventory_id: string }
        Returns: undefined
      }
      prov__log: {
        Args: {
          _accion: string
          _new: Json
          _old: Json
          _ref: string
          _ronda: number
          _uid: string
        }
        Returns: undefined
      }
      prov__resolver_proveedor: {
        Args: { _codigo: string; _nombre: string }
        Returns: string
      }
      prov__resolver_referencias: {
        Args: { _inventory_id: string; _refs: string[] }
        Returns: {
          descripcion: string
          material_type: Database["public"]["Enums"]["material_type"]
          ref: string
          referencia: string
        }[]
      }
      prov__validar: { Args: { _id: string; _uid: string }; Returns: Json }
      prov_agregar_referencia: {
        Args: {
          _confirmar_nueva?: boolean
          _descripcion?: string
          _familia?: string
          _inventory_id: string
          _proveedor_id: string
          _referencia: string
          _um?: string
        }
        Returns: Json
      }
      prov_auditoria: {
        Args: { _inventory_id: string }
        Returns: {
          audit_round: number
          c1: number
          c2: number
          c3: number
          codigo_erp: string
          costo_u: number
          descripcion: string
          dif_und: number
          dif_valor: number
          erp_disponible: number
          erp_reservada: number
          erp_total: number
          factor_um: number
          fecha_corte_erp: string
          id: string
          material_type: string
          motivo: string
          observacion: string
          origen: string
          origen_ref: string
          proveedor: string
          proveedor_id: string
          referencia: string
          soporte: string
          soporte_archivo: string
          status: string
          tipo_proveedor: string
          um: string
          validado: number
          validado_ronda: number
        }[]
      }
      prov_captura: {
        Args: { _inventory_id: string; _proveedor_id: string }
        Returns: {
          audit_round: number
          c1: number
          c2: number
          c3: number
          descripcion: string
          erp_total: number
          factor_um: number
          id: string
          material_type: string
          motivo: string
          observacion: string
          origen_ref: string
          referencia: string
          status: string
          um: string
          validado: number
        }[]
      }
      prov_cerrar_forzado: {
        Args: { _id: string; _motivo: string }
        Returns: Json
      }
      prov_control_maestra: { Args: { _inventory_id: string }; Returns: Json }
      prov_crear_referencia: {
        Args: {
          _confirmar_nueva?: boolean
          _descripcion?: string
          _familia: string
          _inventory_id: string
          _referencia: string
        }
        Returns: Json
      }
      prov_guardar_conteo: {
        Args: {
          _cantidad: number
          _id: string
          _observacion?: string
          _ronda: number
        }
        Returns: Json
      }
      prov_guardar_sesion: {
        Args: { _datos: Json; _inventory_id: string; _proveedor_id: string }
        Returns: string
      }
      prov_historial: { Args: { _id: string }; Returns: Json }
      prov_importar_conteos: {
        Args: {
          _alias?: Json
          _confirmar_cambios?: boolean
          _filas: Json
          _historica?: boolean
          _inventory_id: string
          _sesiones?: Json
        }
        Returns: Json
      }
      prov_importar_saldos: {
        Args: { _fecha_corte: string; _filas: Json; _inventory_id: string }
        Returns: Json
      }
      prov_norm: { Args: { _t: string }; Returns: string }
      prov_previsualizar_conteos: {
        Args: { _filas: Json; _inventory_id: string }
        Returns: Json
      }
      prov_previsualizar_saldos: {
        Args: { _filas: Json; _inventory_id: string }
        Returns: Json
      }
      prov_puede_capturar: { Args: { _proveedor_id: string }; Returns: boolean }
      prov_puede_capturar_ruta: { Args: { _name: string }; Returns: boolean }
      prov_puede_ver: { Args: { _proveedor_id: string }; Returns: boolean }
      prov_puede_ver_item: {
        Args: { _prov_inventario_id: string }
        Returns: boolean
      }
      prov_reabrir: { Args: { _id: string; _motivo: string }; Returns: Json }
      prov_revalidar: { Args: { _id: string }; Returns: Json }
      prov_vaciar_zona: {
        Args: { _confirmacion: string; _inventory_id: string }
        Returns: Json
      }
      prov_validar_manual: {
        Args: {
          _cantidad: number
          _id: string
          _motivo: string
          _soporte: string
          _soporte_archivo?: string
        }
        Returns: Json
      }
      prov_ve_erp: { Args: { _proveedor_id: string }; Returns: boolean }
      pt_auto_close_c4: {
        Args: { _inv: string; _referencia: string; _user: string }
        Returns: Json
      }
      pt_reopen_reference: {
        Args: {
          _inventory_id: string
          _reason: string
          _referencia: string
          _user_id: string
        }
        Returns: Json
      }
      pt_revalidate_reference: {
        Args: { _inventory_id: string; _referencia: string; _user_id: string }
        Returns: Json
      }
      pt_upsert_validated_count: {
        Args: {
          _inventory_id: string
          _location_id: string
          _quantity: number
          _reason: string
          _referencia: string
          _round: number
          _validated_by: string
        }
        Returns: undefined
      }
      pt_validate_and_close_round: {
        Args: { _inventory_id: string; _referencia: string; _user_id: string }
        Returns: Json
      }
      puede_mover_punto_en: {
        Args: {
          _bodega: string
          _inventory_id: string
          _nombre: string
          _uid: string
        }
        Returns: boolean
      }
      puntos_de_bodega: { Args: { _location_id: string }; Returns: string[] }
      rechazar_lider_proveedores: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      referencias_parecidas: {
        Args: { _inventory_id: string; _texto: string; _tipo: string }
        Returns: Json
      }
      referencias_sin_ubicacion: {
        Args: { _bodega?: string; _inventory_id: string }
        Returns: {
          bodega: string
          control: boolean
          erp_bodega: number
          erp_total: number
          familia: string
          referencia: string
        }[]
      }
      registrar_conteo_en_existente: {
        Args: { _cantidad: number; _location_id: string; _round?: number }
        Returns: Json
      }
      registrar_exportacion_a_montar: {
        Args: { _ambito: string; _archivo: string; _inventory_id: string }
        Returns: string
      }
      reopen_reference: {
        Args: {
          _bodega: string
          _inventory_id: string
          _reason: string
          _reference: string
          _user_id: string
        }
        Returns: Json
      }
      reporte_ubicaciones_duplicadas: {
        Args: { _inventory_id: string }
        Returns: Json
      }
      resolver_referencia: {
        Args: { _inventory_id: string; _texto: string }
        Returns: string
      }
      revalidate_reference: {
        Args: {
          _bodega: string
          _inventory_id: string
          _reference: string
          _user_id: string
        }
        Returns: Json
      }
      revertir_ajustes_cierre: {
        Args: { _lote_id: string; _motivo: string }
        Returns: Json
      }
      revertir_depuracion_ubicaciones: {
        Args: { _lote_id: string; _motivo: string }
        Returns: Json
      }
      show_limit: { Args: Record<PropertyKey, never>; Returns: number }
      show_trgm: { Args: { "": string }; Returns: string[] }
      simulacion__fila: {
        Args: { _id: string; _inv: string; _ref: string; _tipo: string }
        Returns: Json
      }
      simulacion__q: { Args: { e: number; f: number }; Returns: number }
      simulacion_activa: { Args: { _inventory_id: string }; Returns: Json }
      simulacion_completar: {
        Args: { _actor: string; _inventory_id: string }
        Returns: Json
      }
      simulacion_generar: {
        Args: { _actor: string; _inventory_id: string; _semilla: number }
        Returns: Json
      }
      simulacion_limpiar: { Args: { _inventory_id: string }; Returns: Json }
      simulacion_proveedores: {
        Args: { _actor: string; _inventory_id: string }
        Returns: Json
      }
      ubicaciones_compartidas: {
        Args: { _inventory_id: string }
        Returns: {
          bodega: string
          esperando: boolean
          falta: boolean
          location_id: string
          n_ubicaciones: number
          otras: Json
          referencia: string
          ronda: number
        }[]
      }
      ubicaciones_duplicadas_base: {
        Args: { _inventory_id: string }
        Returns: {
          ajuste_vigente: boolean
          bodega: string
          c1: number
          c2: number
          c3: number
          c4: number
          c5: number
          cantidad_vigente: number
          clave: string
          costo_u: number
          created_at: string
          es_ganadora: boolean
          estado: string
          familia: Database["public"]["Enums"]["material_type"]
          lider: string
          location_id: string
          location_name: string
          n_conteos: number
          punto_referencia: string
          referencia: string
          ronda: number
          total_conteos: number
          validado: number
          validado_ronda: number
        }[]
      }
      ubicaciones_importar: {
        Args: {
          _aplicar?: boolean
          _archivo?: string
          _filas: Json
          _inventory_id: string
        }
        Returns: Json
      }
      ubicaciones_movibles: {
        Args: { _busqueda?: string; _inventory_id: string }
        Returns: {
          bodega: string
          descripcion: string
          lider: string
          location_id: string
          location_name: string
          punto_referencia: string
          referencia: string
        }[]
      }
      update_master_costs: {
        Args: {
          _file_name?: string
          _inventory_id: string
          _items: Json
          _material_type: Database["public"]["Enums"]["material_type"]
        }
        Returns: Json
      }
      upsert_validated_count: {
        Args: {
          _inventory_id: string
          _location_id: string
          _master_reference: string
          _quantity: number
          _reason: string
          _round: number
          _validated_by: string
        }
        Returns: undefined
      }
      usuario_con_rol: { Args: { _user_id: string }; Returns: boolean }
      validate_and_close_round: {
        Args: { _admin_id: string; _inventory_id?: string; _reference: string }
        Returns: Json
      }
      validate_bucket: {
        Args: {
          _admin_id: string
          _bodega: string
          _inv: string
          _reference: string
        }
        Returns: Json
      }
      valorizacion_bodega: {
        Args: { _inventory_id: string }
        Returns: {
          bodega: string
          cant_a_montar: number
          cant_validada_inactivas: number
          control: string
          costo_u: number
          dif_valor: number
          erp_bodega: number
          estado: string
          familia: Database["public"]["Enums"]["material_type"]
          motivo_ajuste: string
          num_ubicaciones: number
          origen: string
          referencia: string
          sin_costo: boolean
          soporte_ajuste: string
          valor_a_montar: number
          valor_inicial: number
        }[]
      }
      valorizacion_bodega_base: {
        Args: { _inventory_id: string }
        Returns: {
          bodega: string
          cant_a_montar: number
          cant_validada_inactivas: number
          control: string
          costo_u: number
          dif_valor: number
          erp_bodega: number
          estado: string
          familia: Database["public"]["Enums"]["material_type"]
          num_ubicaciones: number
          referencia: string
          sin_costo: boolean
          valor_a_montar: number
          valor_inicial: number
        }[]
      }
      valorizacion_matriz: {
        Args: { _inventory_id: string }
        Returns: {
          abiertas: number
          auditadas: number
          bodega: string
          costo_dif_negativa: number
          costo_dif_positiva: number
          familia: string
          forzadas: number
          referencias: number
          total_inv_a_montar: number
          total_inv_inicial: number
          valor_ajustes_cierre: number
        }[]
      }
      valorizacion_proveedores: {
        Args: { _inventory_id: string }
        Returns: {
          cant_a_montar: number
          codigo: string
          costo_u: number
          dif_valor: number
          erp: number
          estado: string
          familia: string
          id: string
          proveedor: string
          referencia: string
          sin_costo: boolean
          valor_a_montar: number
          valor_inicial: number
        }[]
      }
      valorizacion_resumen: {
        Args: { _inventory_id: string }
        Returns: {
          bodega: string
          costo_dif_negativa: number
          costo_dif_positiva: number
          familia: Database["public"]["Enums"]["material_type"]
          referencias: number
          total_inv_a_montar: number
          total_inv_inicial: number
          valor_ajustes_cierre: number
        }[]
      }
      ver_como_registrar: {
        Args: {
          _evento: string
          _nota?: string
          _rol: string
          _usuario?: string
        }
        Returns: undefined
      }
    }
    Enums: {
      app_role:
        | "superadmin"
        | "admin"
        | "admin_mp"
        | "admin_pp"
        | "supervisor"
        | "visualizador"
        | "lider_proveedores"
      material_type: "MP" | "PP" | "PT"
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
      app_role: [
        "superadmin",
        "admin",
        "admin_mp",
        "admin_pp",
        "supervisor",
        "visualizador",
        "lider_proveedores",
      ],
      material_type: ["MP", "PP", "PT"],
    },
  },
} as const
