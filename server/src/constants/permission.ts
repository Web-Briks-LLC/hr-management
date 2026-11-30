export const PERMISSION_KEYS = [
    'production.qc.request',
    'production.qc.review',
    'production.qc.approve',
    'production.qc.revise',
] as const;

export type PermissionKey = (typeof PERMISSION_KEYS)[number];

export const PERMISSION_SCOPE_TYPES = [
    'role',
    'department',
    'designation',
    'staff',
] as const;

export type PermissionScopeType = (typeof PERMISSION_SCOPE_TYPES)[number];

export const DEFAULT_PERMISSION_ASSIGNMENTS: Array<{
    permission: PermissionKey;
    scopeType: PermissionScopeType;
    scopeValue: string;
}> = [
    {
        permission: 'production.qc.request',
        scopeType: 'department',
        scopeValue: 'production',
    },
    {
        permission: 'production.qc.request',
        scopeType: 'designation',
        scopeValue: 'photo_editor',
    },
    ...(['production.qc.review', 'production.qc.approve', 'production.qc.revise'] as const).map((permission) => ({
        permission,
        scopeType: 'designation' as const,
        scopeValue: 'quality_assurance',
    })),
    ...(['super_admin', 'admin', 'hr_manager', 'team_leader', 'staff'] as const).map((role) => ({
        permission: 'production.qc.request' as const,
        scopeType: 'role' as const,
        scopeValue: role,
    })),
    ...(['super_admin', 'admin', 'hr_manager', 'team_leader'] as const).flatMap((role) =>
        (['production.qc.review', 'production.qc.approve', 'production.qc.revise'] as const).map((permission) => ({
            permission,
            scopeType: 'role' as const,
            scopeValue: role,
        })),
    ),
];
