"use client";

import { useMemo, useState } from "react";
import { ShieldCheck, Trash2, Users } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Role } from "@/constants/role";
import { useGetAllDepartmentsQuery } from "@/redux/features/department/departmentApi";
import { useGetAllDesignationsQuery } from "@/redux/features/designation/designationApi";
import { useGetStaffsQuery } from "@/redux/features/staff/staffApi";
import {
    type PermissionKey,
    type PermissionScopeType,
    useCreatePermissionMutation,
    useDeletePermissionMutation,
    useGetPermissionsQuery,
} from "@/redux/features/permission/permissionApi";

const permissionLabels: Record<PermissionKey, { title: string; description: string }> = {
    "production.qc.request": { title: "Send work for review", description: "Submit completed editing work to the QC queue." },
    "production.qc.review": { title: "Review QC work", description: "Open and review submitted production work." },
    "production.qc.approve": { title: "Approve images", description: "Approve images after quality checking." },
    "production.qc.revise": { title: "Request changes", description: "Send images back for revision." },
};

const scopeLabels: Record<PermissionScopeType, string> = {
    role: "Role",
    department: "Department",
    designation: "Designation",
    staff: "Individual staff",
};

export default function PermissionsPage() {
    const { data, isLoading } = useGetPermissionsQuery();
    const { data: departmentData } = useGetAllDepartmentsQuery(undefined);
    const { data: designationData } = useGetAllDesignationsQuery(undefined);
    const { data: staffData } = useGetStaffsQuery({ limit: 1000, status: "active" });
    const [createPermission, { isLoading: isCreating }] = useCreatePermissionMutation();
    const [deletePermission] = useDeletePermissionMutation();
    const [permission, setPermission] = useState<PermissionKey>("production.qc.request");
    const [scopeType, setScopeType] = useState<PermissionScopeType>("role");
    const [scopeValue, setScopeValue] = useState("");

    const values = useMemo(() => {
        if (scopeType === "role") return Object.values(Role).map((value) => ({ value, label: value.replaceAll("_", " ") }));
        if (scopeType === "department") return (departmentData?.departments || []).map((item: { name: string }) => ({ value: item.name, label: item.name }));
        if (scopeType === "designation") return (designationData?.designations || []).map((item: { title: string }) => ({ value: item.title, label: item.title }));
        return (staffData?.staffs || []).map((staff: { userId?: string; user?: { _id?: string; name?: string }; staffId?: string }) => ({
            value: staff.userId || staff.user?._id || "",
            label: `${staff.user?.name || "Unnamed staff"} (${staff.staffId || "no staff ID"})`,
        })).filter((item: { value: string }) => item.value);
    }, [departmentData, designationData, scopeType, staffData]);

    const addAssignment = async () => {
        if (!scopeValue) return toast.error("Select who should receive this permission.");
        try {
            await createPermission({ permission, scopeType, scopeValue }).unwrap();
            setScopeValue("");
            toast.success("Permission assigned");
        } catch (error: unknown) {
            const message = (error as { data?: { message?: string } })?.data?.message;
            toast.error(message || "Could not assign permission");
        }
    };

    const removeAssignment = async (id: string) => {
        try {
            await deletePermission(id).unwrap();
            toast.success("Permission removed");
        } catch {
            toast.error("Could not remove permission");
        }
    };

    return (
        <div className="space-y-6">
            <div>
                <div className="flex items-center gap-3">
                    <div className="rounded-xl bg-primary/10 p-3 text-primary"><ShieldCheck className="size-6" /></div>
                    <div><h1 className="text-2xl font-bold tracking-tight">Permissions</h1><p className="text-sm text-muted-foreground">Control who can send, review, approve, or revise production work.</p></div>
                </div>
            </div>

            <Card>
                <CardHeader><CardTitle>Assign a permission</CardTitle><CardDescription>Permission is granted when a user matches any selected role, department, designation, or individual staff rule.</CardDescription></CardHeader>
                <CardContent className="grid gap-4 md:grid-cols-[1.35fr_0.8fr_1fr_auto] md:items-end">
                    <div className="space-y-2"><Label>Permission</Label><Select value={permission} onValueChange={(value) => setPermission(value as PermissionKey)}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent>{Object.entries(permissionLabels).map(([value, item]) => <SelectItem key={value} value={value}>{item.title}</SelectItem>)}</SelectContent></Select></div>
                    <div className="space-y-2"><Label>Applies to</Label><Select value={scopeType} onValueChange={(value) => { setScopeType(value as PermissionScopeType); setScopeValue(""); }}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent>{Object.entries(scopeLabels).map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}</SelectContent></Select></div>
                    <div className="space-y-2"><Label>{scopeLabels[scopeType]}</Label><Select value={scopeValue} onValueChange={setScopeValue}><SelectTrigger><SelectValue placeholder={`Select ${scopeLabels[scopeType].toLowerCase()}`} /></SelectTrigger><SelectContent>{values.map((item: { value: string; label: string }) => <SelectItem key={item.value} value={item.value}>{item.label}</SelectItem>)}</SelectContent></Select></div>
                    <Button onClick={addAssignment} disabled={isCreating}><Users className="size-4" />Assign</Button>
                </CardContent>
            </Card>

            <Card>
                <CardHeader><CardTitle>Active permission rules</CardTitle><CardDescription>Remove a rule when that group should no longer have access.</CardDescription></CardHeader>
                <CardContent className="p-0"><ScrollArea className="h-[min(55vh,520px)]"><Table><TableHeader><TableRow><TableHead>Permission</TableHead><TableHead>Applies to</TableHead><TableHead>Value</TableHead><TableHead className="w-16" /></TableRow></TableHeader><TableBody>{isLoading ? <TableRow><TableCell colSpan={4}>Loading permissions...</TableCell></TableRow> : (data?.assignments || []).map((assignment) => <TableRow key={assignment._id}><TableCell><div className="font-medium">{permissionLabels[assignment.permission]?.title || assignment.permission}</div><div className="text-xs text-muted-foreground">{assignment.permission}</div></TableCell><TableCell><Badge variant="outline">{scopeLabels[assignment.scopeType]}</Badge></TableCell><TableCell className="max-w-[280px] truncate">{assignment.scopeValue.replaceAll("_", " ")}</TableCell><TableCell><Button variant="ghost" size="icon" onClick={() => removeAssignment(assignment._id)} aria-label="Remove permission"><Trash2 className="size-4 text-destructive" /></Button></TableCell></TableRow>)}</TableBody></Table></ScrollArea></CardContent>
            </Card>
        </div>
    );
}
