import { apiSlice } from "@/redux/api/apiSlice";

export type PermissionKey =
    | "production.qc.request"
    | "production.qc.review"
    | "production.qc.approve"
    | "production.qc.revise";

export type PermissionScopeType = "role" | "department" | "designation" | "staff";

export interface PermissionAssignment {
    _id: string;
    permission: PermissionKey;
    scopeType: PermissionScopeType;
    scopeValue: string;
}

export const permissionApi = apiSlice.injectEndpoints({
    endpoints: (builder) => ({
        getPermissions: builder.query<{
            permissions: PermissionKey[];
            assignments: PermissionAssignment[];
        }, void>({
            query: () => "/permissions",
            providesTags: ["Permission"],
        }),
        getMyPermissions: builder.query<{ permissions: PermissionKey[] }, void>({
            query: () => "/permissions/me",
            providesTags: ["Permission"],
        }),
        createPermission: builder.mutation<PermissionAssignment, {
            permission: PermissionKey;
            scopeType: PermissionScopeType;
            scopeValue: string;
        }>({
            query: (body) => ({ url: "/permissions", method: "POST", body }),
            invalidatesTags: ["Permission"],
        }),
        deletePermission: builder.mutation<void, string>({
            query: (id) => ({ url: `/permissions/${id}`, method: "DELETE" }),
            invalidatesTags: ["Permission"],
        }),
    }),
});

export const {
    useGetPermissionsQuery,
    useGetMyPermissionsQuery,
    useCreatePermissionMutation,
    useDeletePermissionMutation,
} = permissionApi;
