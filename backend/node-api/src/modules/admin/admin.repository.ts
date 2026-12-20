import type { PoolClient, QueryResultRow } from 'pg';
import { AppError } from '../../core/errors/app-error.js';

import type {
  AdminAuditMetadata,
  AdminProfile,
  AdminRow,
  AdminStatus,
  AuditListQuery,
  SaveTechnicalAreaInput,
  SaveTechnicalRoleInput,
  SaveUserInput,
  UserListQuery,
} from './admin.types.js';

export interface MonitoringIssueRow extends QueryResultRow {
  readonly code: string;
  readonly entity: string;
  readonly entity_id: string;
  readonly message: string;
}

export interface MonitoringSummaryRow extends QueryResultRow {
  readonly audit_events_24h: number | string;
  readonly declared_tables: number | string;
}

export class AdminRepository {
  async ensureDefaultProfiles(client: PoolClient, tenantId: string): Promise<void> {
    const sharedRead = [
      'cmms.structure.read',
      'cmms.assets.read',
      'cmms.parameters.read',
      'cmms.materials.read',
      'maintenance.checklists.read',
      'maintenance.plans.read',
      'maintenance.work-orders.read',
      'maintenance.executions.read',
      'maintenance.occurrences.read',
      'maintenance.stops.read',
      'maintenance.alerts.read',
      'maintenance.shared.read',
      'workflow.notifications.read',
      'analytics.technical.read',
    ];
    const definitions = [
      {
        code: 'PCM',
        name: 'Planejador PCM',
        type: 'MANAGER',
        capabilities: [
          ...sharedRead,
          'maintenance.shared.request',
          'cmms.structure.manage',
          'cmms.assets.manage',
          'cmms.parameters.manage',
          'cmms.materials.manage',
          'cmms.readings.create',
          'maintenance.checklists.manage',
          'maintenance.checklists.review',
          'maintenance.checklists.publish',
          'maintenance.plans.manage',
          'maintenance.plans.publish',
          'access.post.maintenance.work_orders.workOrderId.promote_to_plan',
          'cmms.imports.manage',
          'admin.technical-structure.manage',
          'maintenance.work-orders.manage',
          'maintenance.work-orders.review',
          'maintenance.work-orders.release',
          'maintenance.actions.assign',
          'maintenance.stops.manage',
          'maintenance.alerts.manage',
        ],
      },
      {
        code: 'TECNICO',
        name: 'Técnico de manutenção',
        type: 'OPERATOR',
        capabilities: [
          'cmms.structure.read',
          'cmms.assets.read',
          'maintenance.work-orders.read',
          'maintenance.executions.read',
          'maintenance.executions.perform',
          'workflow.notifications.read',
        ],
      },
      {
        code: 'QUALIDADE',
        name: 'Técnico de qualidade',
        type: 'CUSTOM',
        capabilities: [
          'cmms.structure.read',
          'cmms.assets.read',
          'maintenance.checklists.read',
          'maintenance.checklists.review',
          'maintenance.work-orders.read',
          'maintenance.work-orders.review',
          'maintenance.shared.read',
          'maintenance.shared.request',
          'access.get.shared.assets',
          'access.get.shared.resolve_code',
          'access.post.shared.requests',
          'access.get.shared.requests',
          'access.get.shared.requests.id',
          'access.put.shared.requests.id',
          'access.get.shared.orders',
          'access.get.shared.orders.id',
          'maintenance.shared.observe.quality',
          'workflow.notifications.read',
        ],
      },
      {
        code: 'SEGURANCA',
        name: 'Técnico de segurança',
        type: 'CUSTOM',
        capabilities: [
          'cmms.structure.read',
          'cmms.assets.read',
          'maintenance.checklists.read',
          'maintenance.checklists.review',
          'maintenance.work-orders.read',
          'maintenance.work-orders.review',
          'maintenance.shared.read',
          'maintenance.shared.request',
          'access.get.shared.assets',
          'access.get.shared.resolve_code',
          'access.post.shared.requests',
          'access.get.shared.requests',
          'access.get.shared.requests.id',
          'access.put.shared.requests.id',
          'access.get.shared.orders',
          'access.get.shared.orders.id',
          'maintenance.shared.observe.safety',
          'workflow.notifications.read',
        ],
      },
      {
        code: 'PRODUCAO',
        name: 'Produção',
        type: 'OPERATOR',
        capabilities: [
          'cmms.structure.read',
          'cmms.assets.read',
          'maintenance.occurrences.read',
          'maintenance.occurrences.report',
          'maintenance.shared.read',
          'maintenance.shared.request',
          'maintenance.stops.read',
          'workflow.notifications.read',
        ],
      },
    ] as const;

    for (const definition of definitions) {
      const inserted = await client.query<{ id: string }>(
        `INSERT INTO iam.roles (tenant_id,code,name,description,role_type,protected,status)
         VALUES ($1,$2,$3,$4,$5,false,'ACTIVE')
         ON CONFLICT (tenant_id,code) DO NOTHING RETURNING id`,
        [
          tenantId,
          definition.code,
          definition.name,
          `${definition.name} · perfil predefinido editável.`,
          definition.type,
        ],
      );
      const roleId =
        inserted.rows[0]?.id ??
        (
          await client.query<{ id: string }>(
            `SELECT id FROM iam.roles
         WHERE tenant_id=$1 AND code=$2 AND deleted_at IS NULL
         LIMIT 1`,
            [tenantId, definition.code],
          )
        ).rows[0]?.id;
      if (!roleId) continue;
      await client.query(
        `INSERT INTO iam.role_capabilities (tenant_id,role_id,capability_id,effect)
         SELECT $1,$2,capability.id,'ALLOW' FROM iam.capabilities capability
         WHERE capability.status='ACTIVE' AND capability.code=ANY($3::text[])
         ON CONFLICT (tenant_id,role_id,capability_id) DO NOTHING`,
        [tenantId, roleId, [...definition.capabilities]],
      );
    }
  }

  async createCustomProfile(
    client: PoolClient,
    tenantId: string,
    code: string,
    name: string,
  ): Promise<string> {
    const result = await client.query<{ id: string }>(
      `INSERT INTO iam.roles (tenant_id,code,name,description,role_type,protected,status)
       VALUES ($1,$2,$3,$4,'CUSTOM',false,'ACTIVE') RETURNING id`,
      [tenantId, code, name, `${name} · perfil personalizado.`],
    );
    const id = result.rows[0]?.id;
    if (!id) throw new Error('O PostgreSQL não retornou o identificador do perfil.');
    return id;
  }

  async identityRoles(client: PoolClient): Promise<readonly AdminRow[]> {
    const result = await client.query<AdminRow>(
      `SELECT id, code, name, role_type, protected FROM iam.roles
       WHERE tenant_id=current_setting('app.tenant_id')::uuid
         AND status='ACTIVE' AND deleted_at IS NULL
       ORDER BY (role_type='ADMIN') DESC, code COLLATE "C", id`,
    );
    return result.rows;
  }

  async requireIdentityRole(client: PoolClient, code: string) {
    const result = await client.query<{
      id: string;
      code: string;
      role_type: string;
      protected: boolean;
    }>(
      `SELECT id, code, role_type, protected FROM iam.roles
       WHERE tenant_id=current_setting('app.tenant_id')::uuid
         AND status='ACTIVE' AND deleted_at IS NULL
         AND (code=$1 OR ($1='GESTOR' AND code='GESTOR_TECNICO'))
       ORDER BY (code=$1) DESC LIMIT 1 FOR SHARE`,
      [code],
    );
    const role = result.rows[0];
    if (!role)
      throw new AppError({
        code: 'ADMIN_ROLE_NOT_FOUND',
        message: 'Perfil ativo não encontrado nesta empresa.',
        statusCode: 422,
      });
    return role;
  }

  async listUsers(client: PoolClient, query: UserListQuery): Promise<readonly AdminRow[]> {
    const result = await client.query<AdminRow>(
      `SELECT usuario.id, usuario.name AS nome, usuario.email,
              usuario.employee_number AS matricula,
              COALESCE(papel.code,'') AS perfil, papel.code AS "primaryRoleCode", papel.role_type AS "roleType",
              COALESCE(papel.codes, ARRAY[]::text[]) AS "roleCodes",
              CASE WHEN usuario.status = 'ACTIVE' THEN 'ATIVO' ELSE 'INATIVO' END AS status,
              CASE WHEN usuario.first_access_required THEN 'SIM' ELSE 'NAO' END AS primeiro_acesso,
              usuario.failed_login_attempts AS tentativas_login,
              usuario.locked_until AS bloqueado_ate, usuario.last_login_at AS ultimo_login_em,
              usuario.password_changed_at AS senha_atualizada_em,
              usuario.recovery_reference AS recuperacao_referencia,
              usuario.recovery_requested_at AS recuperacao_solicitada_em,
              (usuario.recovery_reference IS NOT NULL) AS recuperacao_pendente,
              count(DISTINCT sessao.id) FILTER (
                WHERE sessao.status = 'ACTIVE' AND sessao.expires_at > clock_timestamp()
              )::integer AS sessoes_ativas,
              usuario.created_at AS criado_em, usuario.updated_at AS atualizado_em,
              atribuicao.technical_area_id AS area_id,
              atribuicao.technical_role_id AS cargo_id,
              area.name AS area_nome,
              cargo.name AS cargo_nome,
              usuario.specialties::text AS especialidades_json,
              COALESCE(usuario.metadata->'scope_ids', '[]'::jsonb)::text AS escopo_ids_json
       FROM iam.users usuario
       LEFT JOIN LATERAL (
         SELECT role.code, role.role_type,
                array_agg(role.code) OVER (
                  ORDER BY (role.role_type='ADMIN') DESC, role.code COLLATE "C", role.id
                  ROWS BETWEEN UNBOUNDED PRECEDING AND UNBOUNDED FOLLOWING
                ) AS codes
         FROM iam.user_roles link JOIN iam.roles role
           ON role.tenant_id=link.tenant_id AND role.id=link.role_id
         WHERE link.tenant_id=usuario.tenant_id AND link.user_id=usuario.id
           AND link.valid_from <= clock_timestamp()
           AND (link.valid_until IS NULL OR link.valid_until > clock_timestamp())
           AND role.status='ACTIVE' AND role.deleted_at IS NULL
         ORDER BY (role.role_type='ADMIN') DESC, role.code COLLATE "C", role.id LIMIT 1
       ) papel ON true
       LEFT JOIN iam.user_technical_assignments atribuicao
         ON atribuicao.tenant_id = usuario.tenant_id AND atribuicao.user_id = usuario.id
        AND atribuicao.is_primary AND atribuicao.status = 'ACTIVE'
        AND atribuicao.valid_from <= clock_timestamp()
        AND (atribuicao.valid_until IS NULL OR atribuicao.valid_until > clock_timestamp())
       LEFT JOIN iam.technical_areas area
         ON area.tenant_id = usuario.tenant_id AND area.id = atribuicao.technical_area_id
       LEFT JOIN iam.technical_roles cargo
         ON cargo.tenant_id = usuario.tenant_id AND cargo.id = atribuicao.technical_role_id
       LEFT JOIN iam.sessions sessao
         ON sessao.tenant_id = usuario.tenant_id AND sessao.user_id = usuario.id
       WHERE usuario.deleted_at IS NULL
         AND usuario.tenant_id=current_setting('app.tenant_id')::uuid
         AND ($1 = '' OR usuario.name ILIKE '%' || $1 || '%'
              OR usuario.employee_number ILIKE '%' || $1 || '%'
              OR COALESCE(usuario.email, '') ILIKE '%' || $1 || '%')
         AND ($2::text IS NULL OR $2=ANY(papel.codes)
              OR ($2='GESTOR' AND 'GESTOR_TECNICO'=ANY(papel.codes)))
         AND ($3::text IS NULL OR CASE WHEN usuario.status = 'ACTIVE' THEN 'ATIVO' ELSE 'INATIVO' END = $3)
       GROUP BY usuario.id, papel.code, papel.role_type, papel.codes,
                atribuicao.technical_area_id, atribuicao.technical_role_id, area.name, cargo.name
       ORDER BY usuario.name, usuario.id
       LIMIT $4`,
      [query.search, query.profile, query.status, query.limit],
    );
    return result.rows;
  }

  async findUser(client: PoolClient, userId: string): Promise<AdminRow | null> {
    const result = await client.query<AdminRow>(
      `SELECT id, name, email, employee_number, status, first_access_required,
              specialties, metadata
       FROM iam.users WHERE id = $1 AND deleted_at IS NULL FOR UPDATE`,
      [userId],
    );
    return result.rows[0] ?? null;
  }

  async saveUser(
    client: PoolClient,
    tenantId: string,
    actorId: string,
    input: SaveUserInput,
    passwordHash: string | null,
  ): Promise<{
    readonly id: string;
    readonly mode: 'insert' | 'update';
    readonly revoked: number;
  }> {
    const role = await this.requireIdentityRole(client, input.profile);
    let userId = input.id;
    const mode = userId ? 'update' : 'insert';
    const metadata = JSON.stringify({ scope_ids: input.scopeIds });
    if (userId) {
      await client.query(
        `UPDATE iam.users SET name=$2, email=$3, employee_number=$4,
                status=$5, specialties=$6::jsonb,
                metadata=COALESCE(metadata, '{}'::jsonb) || $7::jsonb
         WHERE id=$1 AND deleted_at IS NULL`,
        [
          userId,
          input.name,
          input.email,
          input.employeeNumber,
          input.status === 'ATIVO' ? 'ACTIVE' : 'INACTIVE',
          JSON.stringify(input.specialties),
          metadata,
        ],
      );
    } else {
      const inserted = await client.query<{ id: string }>(
        `INSERT INTO iam.users
           (tenant_id,name,email,employee_number,status,first_access_required,specialties,metadata)
         VALUES ($1,$2,$3,$4,$5,true,$6::jsonb,$7::jsonb) RETURNING id`,
        [
          tenantId,
          input.name,
          input.email,
          input.employeeNumber,
          input.status === 'ATIVO' ? 'ACTIVE' : 'INACTIVE',
          JSON.stringify(input.specialties),
          metadata,
        ],
      );
      userId = inserted.rows[0]?.id ?? null;
    }
    if (!userId) throw new Error('O PostgreSQL não retornou o identificador do usuário.');

    // A legacy single-role edit replaces only the current primary role, preserving secondary roles.
    const current = await client.query<{ role_id: string }>(
      `SELECT link.role_id FROM iam.user_roles link JOIN iam.roles role
         ON role.tenant_id=link.tenant_id AND role.id=link.role_id
       WHERE link.tenant_id=$1 AND link.user_id=$2
         AND link.valid_from <= clock_timestamp()
         AND (link.valid_until IS NULL OR link.valid_until > clock_timestamp())
         AND role.status='ACTIVE' AND role.deleted_at IS NULL
       ORDER BY (role.role_type='ADMIN') DESC, role.code COLLATE "C", role.id LIMIT 1`,
      [tenantId, userId],
    );
    const previous = current.rows[0]?.role_id;
    if (previous && previous !== role.id) {
      await client.query(
        `UPDATE iam.user_roles SET valid_until=clock_timestamp()
        WHERE tenant_id=$1 AND user_id=$2 AND role_id=$3`,
        [tenantId, userId, previous],
      );
    }
    await client.query(
      `INSERT INTO iam.user_roles (tenant_id,user_id,role_id,assigned_by)
       VALUES ($1,$2,$3,$4)
       ON CONFLICT (tenant_id,user_id,role_id) DO UPDATE
       SET valid_from=LEAST(iam.user_roles.valid_from,clock_timestamp()), valid_until=NULL,
           assigned_by=EXCLUDED.assigned_by`,
      [tenantId, userId, role.id, actorId],
    );

    await client.query(
      `UPDATE iam.user_technical_assignments
       SET status='INACTIVE', valid_until=clock_timestamp(), is_primary=false
       WHERE user_id=$1 AND status='ACTIVE'`,
      [userId],
    );
    if (input.areaId) {
      await client.query(
        `INSERT INTO iam.user_technical_assignments
           (tenant_id,user_id,technical_area_id,technical_role_id,is_primary,status,assigned_by)
         VALUES ($1,$2,$3,$4,true,'ACTIVE',$5)`,
        [tenantId, userId, input.areaId, input.technicalRoleId, actorId],
      );
    }

    if (passwordHash) {
      await client.query(
        `INSERT INTO iam.credentials
           (tenant_id,user_id,credential_type,algorithm,password_hash,legacy_migration_status)
         VALUES ($1,$2,'PASSWORD','ARGON2ID',$3,'NOT_REQUIRED')
         ON CONFLICT (tenant_id,user_id,credential_type) DO UPDATE
         SET algorithm='ARGON2ID', password_hash=EXCLUDED.password_hash,
             legacy_hash=NULL, legacy_algorithm=NULL, legacy_migration_status='REHASHED',
             revoked_at=NULL, updated_at=clock_timestamp()`,
        [tenantId, userId, passwordHash],
      );
      await client.query(
        `UPDATE iam.users SET first_access_required=true, password_changed_at=clock_timestamp(),
                failed_login_attempts=0, locked_until=NULL
         WHERE id=$1`,
        [userId],
      );
    }

    const revoked = await this.revokeSessions(client, userId, 'ADMIN_USER_CHANGED');
    return { id: userId, mode, revoked };
  }

  async unlockUser(client: PoolClient, userId: string): Promise<void> {
    await client.query(
      `UPDATE iam.users SET failed_login_attempts=0, locked_until=NULL,
              status=CASE WHEN status='BLOCKED' THEN 'ACTIVE' ELSE status END
       WHERE id=$1 AND deleted_at IS NULL`,
      [userId],
    );
  }

  async resetPassword(client: PoolClient, userId: string, passwordHash: string): Promise<number> {
    await client.query(
      `UPDATE iam.credentials SET algorithm='ARGON2ID', password_hash=$2,
              legacy_hash=NULL, legacy_algorithm=NULL, legacy_migration_status='REHASHED',
              revoked_at=NULL, updated_at=clock_timestamp()
       WHERE user_id=$1 AND credential_type='PASSWORD'`,
      [userId, passwordHash],
    );
    await client.query(
      `UPDATE iam.users SET first_access_required=true, password_changed_at=clock_timestamp(),
              failed_login_attempts=0, locked_until=NULL, recovery_reference=NULL, recovery_requested_at=NULL
       WHERE id=$1 AND deleted_at IS NULL`,
      [userId],
    );
    await client.query(
      `UPDATE iam.recovery_requests SET status='CONSUMED', consumed_at=clock_timestamp()
      WHERE user_id=$1 AND status='PENDING'`,
      [userId],
    );
    await client.query(
      `UPDATE workflow.notifications SET status='RETRACTED'
      WHERE entity_id=$1 AND notification_type='AUTH_RECOVERY_REQUESTED' AND status='ACTIVE'`,
      [userId],
    );
    return this.revokeSessions(client, userId, 'ADMIN_PASSWORD_RESET');
  }

  async revokeSessions(client: PoolClient, userId: string, reason: string): Promise<number> {
    const result = await client.query(
      `UPDATE iam.sessions SET status='REVOKED', revoked_at=clock_timestamp(), revocation_reason=$2
       WHERE user_id=$1 AND status='ACTIVE' AND expires_at > clock_timestamp()`,
      [userId, reason],
    );
    return result.rowCount ?? 0;
  }

  async listAreas(client: PoolClient, status: AdminStatus | null): Promise<readonly AdminRow[]> {
    const result = await client.query<AdminRow>(
      `SELECT id, code AS codigo, name AS nome, description AS descricao,
              CASE WHEN status='ACTIVE' THEN 'ATIVO' ELSE 'INATIVO' END AS status,
              CASE WHEN default_signature_required THEN 'SIM' ELSE 'NAO' END AS exige_assinatura_padrao,
              validation_area AS area_validacao
       FROM iam.technical_areas
       WHERE deleted_at IS NULL
         AND ($1::text IS NULL OR CASE WHEN status='ACTIVE' THEN 'ATIVO' ELSE 'INATIVO' END=$1)
       ORDER BY name`,
      [status],
    );
    return result.rows;
  }

  async listAreasForDisplay(client: PoolClient, status: AdminStatus | null): Promise<readonly AdminRow[]> {
    const result = await client.query<AdminRow>(
      `WITH ranked_areas AS (
         SELECT area.id,area.code AS codigo,area.name AS nome,area.description AS descricao,
                CASE WHEN area.status='ACTIVE' THEN 'ATIVO' ELSE 'INATIVO' END AS status,
                CASE WHEN area.default_signature_required THEN 'SIM' ELSE 'NAO' END AS exige_assinatura_padrao,
                area.validation_area AS area_validacao,
                row_number() OVER (
                  PARTITION BY CASE
                    WHEN upper(area.code) IN ('QUALITY','QUALIDADE') OR lower(area.name) LIKE '%qualidade%'
                      THEN 'VALIDATION:QUALITY'
                    WHEN upper(area.code) IN ('SAFETY','SEGURANCA')
                      OR translate(lower(area.name),'çã','ca') LIKE '%seguranca%'
                      THEN 'VALIDATION:SAFETY'
                    ELSE 'AREA:' || lower(btrim(area.name))
                  END
                  ORDER BY
                    EXISTS (
                      SELECT 1 FROM iam.technical_roles technical_role
                      JOIN iam.user_technical_assignments assignment
                        ON assignment.tenant_id=technical_role.tenant_id
                       AND assignment.technical_role_id=technical_role.id
                      JOIN iam.users assigned_user
                        ON assigned_user.tenant_id=assignment.tenant_id
                       AND assigned_user.id=assignment.user_id
                      WHERE technical_role.tenant_id=area.tenant_id
                        AND technical_role.technical_area_id=area.id
                        AND area.status='ACTIVE'
                        AND technical_role.status='ACTIVE'
                        AND technical_role.deleted_at IS NULL
                        AND technical_role.can_sign
                        AND assignment.status='ACTIVE'
                        AND assignment.valid_from<=clock_timestamp()
                        AND (assignment.valid_until IS NULL OR assignment.valid_until>clock_timestamp())
                        AND assigned_user.status='ACTIVE'
                        AND assigned_user.deleted_at IS NULL
                        AND (assignment.technical_role_id IS NULL OR technical_role.id IS NOT NULL)
                        AND COALESCE(assignment.can_sign_override,technical_role.can_sign,area.default_signature_required,false)
                    ) DESC,
                    area.default_signature_required DESC,
                    area.validation_area DESC,
                    area.created_at,
                    area.id
                ) AS duplicate_rank
         FROM iam.technical_areas area
         WHERE area.deleted_at IS NULL
           AND ($1::text IS NULL OR CASE WHEN area.status='ACTIVE' THEN 'ATIVO' ELSE 'INATIVO' END=$1)
       )
       SELECT id,codigo,nome,descricao,status,exige_assinatura_padrao,area_validacao
       FROM ranked_areas
       WHERE duplicate_rank=1
       ORDER BY nome,id`,
      [status],
    );
    return result.rows;
  }

  async saveArea(
    client: PoolClient,
    tenantId: string,
    actorId: string,
    input: SaveTechnicalAreaInput,
  ): Promise<string> {
    if (input.id) {
      await client.query(
        `UPDATE iam.technical_areas SET code=$2,name=$3,description=$4,
                default_signature_required=$5,status=$6
         WHERE id=$1 AND deleted_at IS NULL`,
        [
          input.id,
          input.code,
          input.name,
          input.description,
          input.defaultSignatureRequired,
          input.status === 'ATIVO' ? 'ACTIVE' : 'INACTIVE',
        ],
      );
      return input.id;
    }
    const result = await client.query<{ id: string }>(
      `INSERT INTO iam.technical_areas
         (tenant_id,code,name,description,default_signature_required,validation_area,status,created_by)
       VALUES ($1,$2,$3,$4,$5,$5,$6,$7) RETURNING id`,
      [
        tenantId,
        input.code,
        input.name,
        input.description,
        input.defaultSignatureRequired,
        input.status === 'ATIVO' ? 'ACTIVE' : 'INACTIVE',
        actorId,
      ],
    );
    const id = result.rows[0]?.id;
    if (!id) throw new Error('O PostgreSQL não retornou a área criada.');
    return id;
  }

  async listRoles(
    client: PoolClient,
    areaId: string | null,
    status: AdminStatus | null,
  ): Promise<readonly AdminRow[]> {
    const result = await client.query<AdminRow>(
      `SELECT id,technical_area_id AS area_id,code AS codigo,name AS nome,description AS descricao,
              CASE WHEN status='ACTIVE' THEN 'ATIVO' ELSE 'INATIVO' END AS status,
              CASE WHEN can_sign THEN 'SIM' ELSE 'NAO' END AS pode_assinar
       FROM iam.technical_roles
       WHERE deleted_at IS NULL AND ($1::uuid IS NULL OR technical_area_id=$1)
         AND ($2::text IS NULL OR CASE WHEN status='ACTIVE' THEN 'ATIVO' ELSE 'INATIVO' END=$2)
       ORDER BY name`,
      [areaId, status],
    );
    return result.rows;
  }

  async findRoleConflict(
    client: PoolClient,
    tenantId: string,
    areaId: string,
    code: string,
    name: string,
    excludeId: string | null = null,
  ): Promise<{ id: string; code: string; name: string } | null> {
    const result = await client.query<{ id: string; code: string; name: string }>(
      `SELECT id,code,name
       FROM iam.technical_roles
       WHERE tenant_id=$1 AND technical_area_id=$2 AND deleted_at IS NULL
         AND ($5::uuid IS NULL OR id<>$5)
         AND (
           upper(regexp_replace(btrim(code), '\\s+', '_', 'g'))=upper($3)
           OR lower(regexp_replace(btrim(name), '\\s+', ' ', 'g'))=lower($4)
         )
       ORDER BY CASE WHEN upper(regexp_replace(btrim(code), '\\s+', '_', 'g'))=upper($3) THEN 0 ELSE 1 END
       LIMIT 1`,
      [
        tenantId,
        areaId,
        code.trim().replace(/\s+/gu, '_'),
        name.trim().replace(/\s+/gu, ' '),
        excludeId,
      ],
    );
    return result.rows[0] ?? null;
  }

  async saveRole(
    client: PoolClient,
    tenantId: string,
    actorId: string,
    input: SaveTechnicalRoleInput,
  ): Promise<string> {
    if (input.id) {
      await client.query(
        `UPDATE iam.technical_roles SET technical_area_id=$2,code=$3,name=$4,description=$5,
                can_sign=$6,status=$7 WHERE id=$1 AND deleted_at IS NULL`,
        [
          input.id,
          input.areaId,
          input.code,
          input.name,
          input.description,
          input.canSign,
          input.status === 'ATIVO' ? 'ACTIVE' : 'INACTIVE',
        ],
      );
      return input.id;
    }
    const result = await client.query<{ id: string }>(
      `INSERT INTO iam.technical_roles
         (tenant_id,technical_area_id,code,name,description,can_sign,status,created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
      [
        tenantId,
        input.areaId,
        input.code,
        input.name,
        input.description,
        input.canSign,
        input.status === 'ATIVO' ? 'ACTIVE' : 'INACTIVE',
        actorId,
      ],
    );
    const id = result.rows[0]?.id;
    if (!id) throw new Error('O PostgreSQL não retornou o cargo criado.');
    return id;
  }

  async permissionMatrix(client: PoolClient): Promise<readonly AdminRow[]> {
    const result = await client.query<AdminRow>(
      `SELECT role.code AS role_code, role.role_type, capability.id, capability.code, capability.name,
              capability.description, capability.protected, capability.ui_metadata, capability.parent_code,
              CASE WHEN role_capability.effect IS NOT NULL THEN role_capability.effect='ALLOW' ELSE COALESCE(parent_permission.effect='ALLOW',false) END AS allowed
       FROM iam.roles role
       CROSS JOIN iam.capabilities capability
       LEFT JOIN iam.role_capabilities role_capability
         ON role_capability.role_id=role.id AND role_capability.capability_id=capability.id
       LEFT JOIN iam.capabilities parent ON parent.code=capability.parent_code
       LEFT JOIN iam.role_capabilities parent_permission ON parent_permission.role_id=role.id AND parent_permission.capability_id=parent.id AND parent_permission.tenant_id=role.tenant_id
       WHERE role.status='ACTIVE' AND capability.status='ACTIVE'
         AND role.deleted_at IS NULL
         AND role.tenant_id=current_setting('app.tenant_id')::uuid
       ORDER BY role.role_type, capability.module, capability.name`,
    );
    return result.rows;
  }

  async savePermissions(
    client: PoolClient,
    profile: AdminProfile,
    permissions: Readonly<Record<string, boolean>>,
    actorId: string,
  ): Promise<void> {
    const role = await this.requireIdentityRole(client, profile);
    if (
      role.role_type === 'ADMIN' &&
      Object.entries(permissions).some(
        ([code, enabled]) =>
          !enabled &&
          ['access.get.admin.permissions', 'access.patch.admin.permissions.profile'].includes(code),
      )
    ) {
      throw new AppError({
        code: 'ADMIN_PROFILE_PROTECTED',
        message:
          'O canal de configuração de acesso do TI deve permanecer habilitado para evitar o bloqueio da administração.',
        statusCode: 409,
      });
    }
    for (const [code, allowed] of Object.entries(permissions)) {
      await client.query(
        `INSERT INTO iam.role_capabilities (tenant_id,role_id,capability_id,effect,granted_by)
         SELECT role.tenant_id,role.id,capability.id,$3,$4
         FROM iam.roles role JOIN iam.capabilities capability ON capability.code=$2
         WHERE role.id=$1 AND role.status='ACTIVE' AND role.deleted_at IS NULL
           AND role.tenant_id=current_setting('app.tenant_id')::uuid
           AND capability.status='ACTIVE'
         ON CONFLICT (tenant_id,role_id,capability_id) DO UPDATE
         SET effect=EXCLUDED.effect,granted_by=EXCLUDED.granted_by,granted_at=clock_timestamp()`,
        [role.id, code, allowed ? 'ALLOW' : 'DENY', actorId],
      );
    }
  }

  async company(client: PoolClient): Promise<AdminRow | null> {
    const result = await client.query<AdminRow>(
      `SELECT tenant.display_name AS nome,
              COALESCE(profile.metadata->>'logo_data_url','') AS logo_data_url,
              COALESCE(profile.updated_at,tenant.updated_at) AS atualizado_em
       FROM platform.tenants tenant
       LEFT JOIN platform.company_profiles profile ON profile.tenant_id=tenant.id
       WHERE tenant.id=platform.current_tenant_id()`,
    );
    return result.rows[0] ?? null;
  }

  async saveCompany(
    client: PoolClient,
    tenantId: string,
    actorId: string,
    name: string,
    logoDataUrl: string,
  ): Promise<void> {
    await client.query(`UPDATE platform.tenants SET display_name=$2 WHERE id=$1`, [tenantId, name]);
    await client.query(
      `INSERT INTO platform.company_profiles (tenant_id,trade_name,metadata,updated_by)
       VALUES ($1,$2,jsonb_build_object('logo_data_url',$3::text),$4)
       ON CONFLICT (tenant_id) DO UPDATE SET trade_name=EXCLUDED.trade_name,
         metadata=platform.company_profiles.metadata || EXCLUDED.metadata,
         updated_by=EXCLUDED.updated_by,updated_at=clock_timestamp()`,
      [tenantId, name, logoDataUrl, actorId],
    );
  }

  async commercialAccess(client: PoolClient): Promise<AdminRow | null> {
    const result = await client.query<AdminRow>(
      `SELECT subscription.status, subscription.ends_at, plan.code AS plano_codigo,
              plan.name AS plano_nome, plan.limits,
              COALESCE(
                jsonb_agg(DISTINCT feature.code) FILTER (
                  WHERE feature.code IS NOT NULL AND COALESCE(
                    (subscription.overrides -> 'features' ->> feature.code)::boolean,
                    plan_feature.enabled, false
                  )
                ), '[]'::jsonb
              ) AS recursos,
              maintenance.id AS janela_id, maintenance.status AS janela_status,
              maintenance.reason AS janela_motivo, maintenance.ends_at AS janela_expira_em
       FROM platform.tenants tenant
       LEFT JOIN platform.tenant_subscriptions subscription ON subscription.tenant_id=tenant.id
        AND subscription.status IN ('TRIAL','ACTIVE','PAST_DUE','SUSPENDED')
       LEFT JOIN platform.commercial_plans plan ON plan.id=subscription.commercial_plan_id
       LEFT JOIN platform.commercial_plan_features plan_feature ON plan_feature.commercial_plan_id=plan.id
       LEFT JOIN platform.feature_catalog feature ON feature.status='ACTIVE'
        AND (feature.id=plan_feature.feature_id OR subscription.overrides ? 'features')
       LEFT JOIN platform.maintenance_windows maintenance ON maintenance.tenant_id=tenant.id AND maintenance.status='OPEN'
       WHERE tenant.id=platform.current_tenant_id()
       GROUP BY subscription.id,plan.id,maintenance.id`,
    );
    return result.rows[0] ?? null;
  }

  async activeConfiguration(client: PoolClient, lock = false): Promise<AdminRow | null> {
    const result = await client.query<AdminRow>(
      `SELECT version.id,version.version_number AS numero,version.status,version.source AS origem,
              version.base_version_id AS base_versao_id,version.configuration AS configuracao,
              version.content_hash_sha256 AS hash_sha256,version.validation_result AS validacao,
              version.created_by AS criado_por,version.created_at AS criado_em,
              version.published_at AS publicado_em
       FROM platform.configuration_versions version
       WHERE version.status='PUBLISHED'
       ORDER BY version.version_number DESC LIMIT 1${lock ? ' FOR UPDATE' : ''}`,
    );
    return result.rows[0] ?? null;
  }

  async configurationDraft(
    client: PoolClient,
    userId: string,
    lock = false,
  ): Promise<AdminRow | null> {
    const result = await client.query<AdminRow>(
      `SELECT id,base_version_id AS base_versao_id,configuration AS configuracao,
              content_hash_sha256 AS hash_sha256,validation_result AS validacao,status,
              created_at AS criado_em,updated_at AS atualizado_em
       FROM platform.configuration_drafts
       WHERE user_id=$1 AND status IN ('EDITING','VALID','INVALID')
       ORDER BY updated_at DESC LIMIT 1${lock ? ' FOR UPDATE' : ''}`,
      [userId],
    );
    return result.rows[0] ?? null;
  }

  async saveConfigurationDraft(
    client: PoolClient,
    tenantId: string,
    userId: string,
    baseVersionId: string | null,
    configuration: Readonly<Record<string, unknown>>,
    hash: string,
    validation: Readonly<Record<string, unknown>>,
    valid: boolean,
  ): Promise<AdminRow> {
    const existing = await this.configurationDraft(client, userId, true);
    if (existing) {
      const result = await client.query<AdminRow>(
        `UPDATE platform.configuration_drafts
         SET base_version_id=$2,configuration=$3::jsonb,content_hash_sha256=$4,
             validation_result=$5::jsonb,status=$6
         WHERE id=$1
         RETURNING id,base_version_id AS base_versao_id,configuration AS configuracao,
                   content_hash_sha256 AS hash_sha256,validation_result AS validacao,updated_at AS atualizado_em`,
        [
          existing.id,
          baseVersionId,
          JSON.stringify(configuration),
          hash,
          JSON.stringify(validation),
          valid ? 'VALID' : 'INVALID',
        ],
      );
      const row = result.rows[0];
      if (!row) throw new Error('Rascunho atualizado sem retorno.');
      return row;
    }
    const result = await client.query<AdminRow>(
      `INSERT INTO platform.configuration_drafts
         (tenant_id,user_id,base_version_id,configuration,content_hash_sha256,validation_result,status)
       VALUES ($1,$2,$3,$4::jsonb,$5,$6::jsonb,$7)
       RETURNING id,base_version_id AS base_versao_id,configuration AS configuracao,
                 content_hash_sha256 AS hash_sha256,validation_result AS validacao,updated_at AS atualizado_em`,
      [
        tenantId,
        userId,
        baseVersionId,
        JSON.stringify(configuration),
        hash,
        JSON.stringify(validation),
        valid ? 'VALID' : 'INVALID',
      ],
    );
    const row = result.rows[0];
    if (!row) throw new Error('Rascunho criado sem retorno.');
    return row;
  }

  async listConfigurationVersions(client: PoolClient, limit: number): Promise<readonly AdminRow[]> {
    const result = await client.query<AdminRow>(
      `SELECT id,version_number AS numero,status,source AS origem,base_version_id AS base_versao_id,
              content_hash_sha256 AS hash_sha256,
              COALESCE((validation_result->>'valido')::boolean,false) AS valido,
              created_by AS criado_por,created_at AS criado_em,published_at AS publicado_em,
              configuration AS configuracao
       FROM platform.configuration_versions
       ORDER BY version_number DESC LIMIT $1`,
      [limit],
    );
    return result.rows;
  }

  async publishConfiguration(
    client: PoolClient,
    tenantId: string,
    userId: string,
    draft: AdminRow,
    origin: 'PUBLICATION' | 'ROLLBACK',
  ): Promise<AdminRow> {
    const active = await this.activeConfiguration(client, true);
    await client.query(
      `UPDATE platform.configuration_versions SET status='SUPERSEDED' WHERE status='PUBLISHED'`,
    );
    const result = await client.query<AdminRow>(
      `INSERT INTO platform.configuration_versions
         (tenant_id,version_number,status,source,base_version_id,configuration,
          content_hash_sha256,validation_result,created_by,published_at)
       VALUES ($1,(SELECT COALESCE(max(version_number),0)+1 FROM platform.configuration_versions),
         'PUBLISHED',$2,$3,$4::jsonb,$5,$6::jsonb,$7,clock_timestamp())
       RETURNING id,version_number AS numero,content_hash_sha256 AS hash_sha256,
                 configuration AS configuracao,published_at AS publicado_em,created_by AS publicado_por`,
      [
        tenantId,
        origin,
        active?.id ?? null,
        JSON.stringify(draft.configuracao),
        draft.hash_sha256,
        JSON.stringify(draft.validacao),
        userId,
      ],
    );
    const row = result.rows[0];
    if (!row) throw new Error('Publicação criada sem retorno.');
    return row;
  }

  async closeConfigurationDraft(client: PoolClient, draftId: string): Promise<void> {
    await client.query(`UPDATE platform.configuration_drafts SET status='PUBLISHED' WHERE id=$1`, [
      draftId,
    ]);
  }

  async openMaintenanceWindow(client: PoolClient): Promise<AdminRow | null> {
    const result = await client.query<AdminRow>(
      `SELECT id,reason,starts_at,ends_at FROM platform.maintenance_windows
       WHERE status='OPEN' AND starts_at<=clock_timestamp() AND ends_at>clock_timestamp()
       ORDER BY starts_at DESC LIMIT 1`,
    );
    return result.rows[0] ?? null;
  }

  async activeCommercialCatalog(client: PoolClient, lock = false): Promise<AdminRow | null> {
    const result = await client.query<AdminRow>(
      `SELECT id,version_number AS numero,status,origin AS origem,base_version_id AS base_versao_id,
              catalog,content_hash_sha256 AS hash_sha256,validation_result AS validacao,
              created_by AS publicado_por,created_at AS publicado_em
       FROM platform.commercial_catalog_versions WHERE status='PUBLISHED'
       ORDER BY version_number DESC LIMIT 1${lock ? ' FOR UPDATE' : ''}`,
    );
    return result.rows[0] ?? null;
  }

  async commercialCatalogDraft(
    client: PoolClient,
    userId: string,
    lock = false,
  ): Promise<AdminRow | null> {
    const result = await client.query<AdminRow>(
      `SELECT id,base_version_id AS base_versao_id,catalog,content_hash_sha256 AS hash_sha256,
              validation_result AS validacao,status,created_at AS criado_em,updated_at AS atualizado_em
       FROM platform.commercial_catalog_drafts
       WHERE user_id=$1 AND status IN ('EDITING','VALID','INVALID')
       ORDER BY updated_at DESC LIMIT 1${lock ? ' FOR UPDATE' : ''}`,
      [userId],
    );
    return result.rows[0] ?? null;
  }

  async saveCommercialCatalogDraft(
    client: PoolClient,
    tenantId: string,
    userId: string,
    baseVersionId: string | null,
    catalog: Readonly<Record<string, unknown>>,
    hash: string,
    validation: Readonly<Record<string, unknown>>,
    valid: boolean,
  ): Promise<AdminRow> {
    const existing = await this.commercialCatalogDraft(client, userId, true);
    if (existing) {
      const result = await client.query<AdminRow>(
        `UPDATE platform.commercial_catalog_drafts SET base_version_id=$2,catalog=$3::jsonb,
                content_hash_sha256=$4,validation_result=$5::jsonb,status=$6
         WHERE id=$1 RETURNING id,base_version_id AS base_versao_id,catalog,
           content_hash_sha256 AS hash_sha256,validation_result AS validacao,updated_at AS atualizado_em`,
        [
          existing.id,
          baseVersionId,
          JSON.stringify(catalog),
          hash,
          JSON.stringify(validation),
          valid ? 'VALID' : 'INVALID',
        ],
      );
      const row = result.rows[0];
      if (!row) throw new Error('Rascunho comercial atualizado sem retorno.');
      return row;
    }
    const result = await client.query<AdminRow>(
      `INSERT INTO platform.commercial_catalog_drafts
         (tenant_id,user_id,base_version_id,catalog,content_hash_sha256,validation_result,status)
       VALUES ($1,$2,$3,$4::jsonb,$5,$6::jsonb,$7)
       RETURNING id,base_version_id AS base_versao_id,catalog,
         content_hash_sha256 AS hash_sha256,validation_result AS validacao,updated_at AS atualizado_em`,
      [
        tenantId,
        userId,
        baseVersionId,
        JSON.stringify(catalog),
        hash,
        JSON.stringify(validation),
        valid ? 'VALID' : 'INVALID',
      ],
    );
    const row = result.rows[0];
    if (!row) throw new Error('Rascunho comercial criado sem retorno.');
    return row;
  }

  async listCommercialCatalogVersions(
    client: PoolClient,
    limit: number,
  ): Promise<readonly AdminRow[]> {
    const result = await client.query<AdminRow>(
      `SELECT id,version_number AS numero,origin AS origem,content_hash_sha256 AS hash_sha256,
              created_by AS publicado_por,created_at AS publicado_em,status,
              catalog,validation_result AS validacao
       FROM platform.commercial_catalog_versions ORDER BY version_number DESC LIMIT $1`,
      [limit],
    );
    return result.rows;
  }

  async publishCommercialCatalog(
    client: PoolClient,
    tenantId: string,
    userId: string,
    draft: AdminRow,
    origin: 'PUBLICATION' | 'ROLLBACK',
  ): Promise<AdminRow> {
    const active = await this.activeCommercialCatalog(client, true);
    await client.query(
      `UPDATE platform.commercial_catalog_versions SET status='SUPERSEDED' WHERE status='PUBLISHED'`,
    );
    const result = await client.query<AdminRow>(
      `INSERT INTO platform.commercial_catalog_versions
         (tenant_id,version_number,status,origin,base_version_id,catalog,content_hash_sha256,
          validation_result,created_by)
       VALUES ($1,(SELECT COALESCE(max(version_number),0)+1 FROM platform.commercial_catalog_versions),
         'PUBLISHED',$2,$3,$4::jsonb,$5,$6::jsonb,$7)
       RETURNING id,version_number AS numero,origin AS origem,catalog,
         content_hash_sha256 AS hash_sha256,created_by AS publicado_por,created_at AS publicado_em`,
      [
        tenantId,
        origin,
        active?.id ?? null,
        JSON.stringify(draft.catalog),
        draft.hash_sha256,
        JSON.stringify(draft.validacao),
        userId,
      ],
    );
    const row = result.rows[0];
    if (!row) throw new Error('Catálogo comercial publicado sem retorno.');
    return row;
  }

  async closeCommercialCatalogDraft(client: PoolClient, draftId: string): Promise<void> {
    await client.query(
      `UPDATE platform.commercial_catalog_drafts SET status='PUBLISHED' WHERE id=$1`,
      [draftId],
    );
  }

  async listAudit(client: PoolClient, query: AuditListQuery): Promise<readonly AdminRow[]> {
    const result = await client.query<AdminRow>(
      `WITH all_events AS (
         SELECT event.id,event.occurred_at,event.action,event.entity_type,event.entity_id,
                event.before_data,event.after_data,event.trace_id,event.role_snapshot,
                event.user_id AS actor_id,event.source,event.user_agent,event.ip_address::text AS ip_address,
                event.redacted_fields,'USER'::text AS actor_type
         FROM audit.events event
       ), filtered AS (
         SELECT event.*,usuario.name AS actor_name
         FROM all_events event
         LEFT JOIN iam.users usuario ON usuario.id=event.actor_id AND event.actor_type='USER'
         WHERE ($1='' OR event.action ILIKE '%'||$1||'%' OR event.entity_type ILIKE '%'||$1||'%'
                      OR COALESCE(event.entity_id,'') ILIKE '%'||$1||'%'
                      OR COALESCE(event.trace_id,'') ILIKE '%'||$1||'%'
                      OR COALESCE(usuario.name,'') ILIKE '%'||$1||'%')
           AND ($2::text IS NULL OR event.action ILIKE $2||'%')
           AND ($3::text IS NULL OR event.entity_type=$3)
           AND ($4::uuid IS NULL OR event.actor_id=$4)
       )
       SELECT page.id,page.occurred_at AS data_hora,page.action AS acao,
              page.entity_type AS entidade,page.entity_id AS registro,
              page.before_data AS antes,page.after_data AS depois,page.trace_id,
              page.role_snapshot AS perfil,page.actor_id AS responsavel_id,
              COALESCE(page.actor_name,'Sistema') AS responsavel,
              page.actor_type AS responsavel_tipo,page.source AS origem,
              page.user_agent,page.ip_address,page.redacted_fields AS campos_ocultos,
              totals.total
       FROM (SELECT count(*)::integer AS total FROM filtered) totals
       LEFT JOIN LATERAL (
         SELECT * FROM filtered ORDER BY occurred_at DESC,id DESC LIMIT $5 OFFSET $6
       ) page ON true
       ORDER BY page.occurred_at DESC NULLS LAST,page.id DESC NULLS LAST`,
      [
        query.search,
        query.actionGroup,
        query.entityType,
        query.responsibleId,
        query.limit,
        query.offset,
      ],
    );
    return result.rows;
  }

  async monitoringSummary(client: PoolClient): Promise<MonitoringSummaryRow> {
    const result = await client.query<MonitoringSummaryRow>(`
      SELECT
        (SELECT count(*) FROM audit.events
          WHERE tenant_id=current_setting('app.tenant_id')::uuid
            AND occurred_at >= clock_timestamp() - interval '24 hours')::integer AS audit_events_24h,
        (SELECT count(*) FROM information_schema.tables
          WHERE table_type = 'BASE TABLE'
            AND table_schema IN ('platform','iam','cmms','maintenance','workflow','governance','audit','migration'))::integer
          AS declared_tables
    `);
    const row = result.rows[0];
    if (!row) throw new Error('O PostgreSQL não retornou o resumo de monitoramento.');
    return row;
  }

  async latestAuditEvent(client: PoolClient): Promise<AdminRow | null> {
    const result = await client.query<AdminRow>(`
      SELECT event.id,event.user_id AS responsavel_id,event.role_snapshot AS perfil,
             event.action AS acao,event.entity_type AS entidade,event.entity_id AS registro,
             event.before_data AS antes,event.after_data AS depois,event.occurred_at AS data_hora
      FROM audit.events event
      WHERE event.tenant_id=current_setting('app.tenant_id')::uuid
      ORDER BY event.occurred_at DESC,event.id DESC
      LIMIT 1
    `);
    return result.rows[0] ?? null;
  }

  async monitoringIssues(client: PoolClient): Promise<readonly MonitoringIssueRow[]> {
    const result = await client.query<MonitoringIssueRow>(`
      WITH tenant_scope AS (
        SELECT current_setting('app.tenant_id')::uuid AS tenant_id
      )
      SELECT * FROM (
        SELECT
          'CHECKLIST_PUBLICADO_SEM_ITENS'::text AS code,
          'checklist_template_versions'::text AS entity,
          version.id::text AS entity_id,
          'Checklist publicado sem etapa ativa.'::text AS message
        FROM maintenance.checklist_template_versions version
        WHERE version.tenant_id = (SELECT tenant_id FROM tenant_scope)
          AND version.status = 'PUBLISHED'
          AND NOT EXISTS (
            SELECT 1 FROM maintenance.checklist_items item
            WHERE item.tenant_id = version.tenant_id
              AND item.checklist_template_version_id = version.id
              AND item.status = 'ACTIVE'
          )

        UNION ALL

        SELECT
          'PLANO_PUBLICADO_CHECKLIST_INVALIDO', 'maintenance_plan_versions', plan.id::text,
          'Plano publicado sem checklist publicado e executável.'
        FROM maintenance.maintenance_plan_versions plan
        LEFT JOIN maintenance.checklist_template_versions checklist
          ON checklist.tenant_id = plan.tenant_id
          AND checklist.id = plan.checklist_template_version_id
        WHERE plan.tenant_id = (SELECT tenant_id FROM tenant_scope)
          AND plan.status = 'PUBLISHED'
          AND (
            checklist.id IS NULL OR checklist.status <> 'PUBLISHED'
            OR NOT EXISTS (
              SELECT 1 FROM maintenance.checklist_items item
              WHERE item.tenant_id = plan.tenant_id
                AND item.checklist_template_version_id = checklist.id
                AND item.status = 'ACTIVE'
            )
          )

        UNION ALL

        SELECT
          'OS_PLANO_INCONSISTENTE', 'work_orders', work_order.id::text,
          'Ordem operacional aponta para plano não publicado ou checklist sem etapas.'
        FROM maintenance.work_orders work_order
        JOIN maintenance.maintenance_plan_versions plan
          ON plan.tenant_id = work_order.tenant_id
          AND plan.id = work_order.maintenance_plan_version_id
        JOIN maintenance.checklist_template_versions checklist
          ON checklist.tenant_id = plan.tenant_id
          AND checklist.id = plan.checklist_template_version_id
        WHERE work_order.tenant_id = (SELECT tenant_id FROM tenant_scope)
          AND work_order.status IN ('APPROVED','RELEASED','IN_PROGRESS','BLOCKED','COMPLETED')
          AND (
            plan.status <> 'PUBLISHED' OR checklist.status <> 'PUBLISHED'
            OR NOT EXISTS (
              SELECT 1 FROM maintenance.checklist_items item
              WHERE item.tenant_id = work_order.tenant_id
                AND item.checklist_template_version_id = checklist.id
                AND item.status = 'ACTIVE'
            )
          )

        UNION ALL

        SELECT
          'ACAO_ABERTA_OS_TERMINAL', 'work_order_actions', action.id::text,
          'Ação aberta vinculada a uma ordem já encerrada.'
        FROM maintenance.work_order_actions action
        JOIN maintenance.work_orders work_order
          ON work_order.tenant_id = action.tenant_id
          AND work_order.id = action.work_order_id
        WHERE action.tenant_id = (SELECT tenant_id FROM tenant_scope)
          AND action.status IN ('PENDING','READY','IN_PROGRESS','BLOCKED')
          AND work_order.status IN ('COMPLETED','CANCELLED','QUARANTINED')

        UNION ALL

        SELECT
          'EXECUCAO_TERMINAL_SEM_FIM', 'executions', execution.id::text,
          'Execução encerrada sem data final registrada.'
        FROM maintenance.executions execution
        WHERE execution.tenant_id = (SELECT tenant_id FROM tenant_scope)
          AND execution.status IN ('COMPLETED','CANCELLED')
          AND execution.completed_at IS NULL

        UNION ALL

        SELECT
          'PARADA_ENCERRADA_SEM_RETORNO', 'equipment_stops', equipment_stop.id::text,
          'Parada encerrada sem horário de retorno operacional.'
        FROM maintenance.equipment_stops equipment_stop
        WHERE equipment_stop.tenant_id = (SELECT tenant_id FROM tenant_scope)
          AND equipment_stop.status IN ('COMPLETED','CANCELLED')
          AND equipment_stop.completed_at IS NULL
      ) issues
      ORDER BY code, entity, entity_id
      LIMIT 300
    `);
    return result.rows;
  }

  async listTechnicalAnalyses(client: PoolClient): Promise<readonly AdminRow[]> {
    const result = await client.query<AdminRow>(
      `SELECT analysis.id,analysis.technical_demand_id AS demanda_id,
              analysis.occurrence_id AS ocorrencia_id,analysis.asset_id AS ativo_id,
              analysis.component_id AS componente_id,analysis.author_id AS autor_id,
              analysis.technical_area_id AS area_id,analysis.technical_role_id AS cargo_id,
              analysis.title AS titulo,analysis.diagnosis AS diagnostico,analysis.risk AS risco,
              analysis.probable_cause AS causa_provavel,analysis.recommendation AS recomendacao,
              CASE WHEN analysis.recommends_checklist THEN 'SIM' ELSE 'NAO' END AS recomenda_checklist,
              CASE WHEN analysis.recommends_work_order THEN 'SIM' ELSE 'NAO' END AS recomenda_os,
              analysis.priority AS prioridade,analysis.status,analysis.sent_to_admin_at AS enviado_admin_em,
              analysis.created_at AS criado_em,analysis.updated_at AS atualizado_em,
              analysis.report::text AS relatorio_tecnico_json
       FROM workflow.technical_analyses analysis
       ORDER BY analysis.sent_to_admin_at DESC NULLS LAST,analysis.created_at DESC`,
    );
    return result.rows;
  }

  async listTechnicalDemands(client: PoolClient, limit: number): Promise<readonly AdminRow[]> {
    const result = await client.query<AdminRow>(
      `SELECT demand.id,demand.demand_type AS tipo,demand.entity_type AS entidade_tipo,
              demand.entity_id AS entidade_id,demand.title AS titulo,demand.description AS descricao,
              demand.priority AS prioridade,demand.status,demand.created_at AS criado_em,
              demand.updated_at AS atualizado_em,demand.current_area_id AS area_id,
              demand.current_technical_role_id AS cargo_id
       FROM workflow.technical_demands demand
       ORDER BY demand.updated_at DESC,demand.id DESC LIMIT $1`,
      [limit],
    );
    return result.rows;
  }

  async audit(
    client: PoolClient,
    tenantId: string,
    actorId: string,
    action: string,
    entityType: string,
    entityId: string | null,
    before: AdminRow | null,
    after: AdminRow | null,
    metadata: AdminAuditMetadata,
  ): Promise<void> {
    await client.query(
      `INSERT INTO audit.events
         (tenant_id,user_id,role_snapshot,action,entity_type,entity_id,before_data,after_data,
          redacted_fields,trace_id,source,user_agent,ip_address)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,
         ARRAY['password','password_hash','token','token_hash_sha256'],
         $9,'ADMINISTRATIVE',$10,$11)`,
      [
        tenantId,
        actorId,
        metadata.roleSnapshot,
        action,
        entityType,
        entityId,
        before ? JSON.stringify(before) : null,
        after ? JSON.stringify(metadata.reason ? { ...after, motivo: metadata.reason } : after) : null,
        metadata.traceId,
        metadata.userAgent,
        metadata.ipAddress,
      ],
    );
  }
}
