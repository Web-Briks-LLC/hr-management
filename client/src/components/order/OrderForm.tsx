'use client';

import { useEffect, useState, useMemo, useRef } from 'react';
import { format } from 'date-fns';
import { createOrderSchema, updateOrderSchema } from '@/validators/order.validator';
import {
    useGetServicesQuery,
    useCreateServiceMutation,
    useUpdateServiceMutation,
} from '@/redux/features/service/serviceApi';
import {
    useGetReturnFileFormatsQuery,
    useCreateReturnFileFormatMutation,
} from '@/redux/features/returnFileFormat/returnFileFormatApi';
import {
    useGetAllClientsQuery,
    useGetAssignedServicesQuery,
} from '@/redux/features/client/clientApi';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select';
import {
    Command,
    CommandEmpty,
    CommandGroup,
    CommandInput,
    CommandItem,
    CommandList,
} from '@/components/ui/command';
import {
    Popover,
    PopoverContent,
    PopoverTrigger,
} from '@/components/ui/popover';
import {
    Loader2,
    Plus,
    X,
    Check,
    ChevronsUpDown,
    Filter,
    Package,
    Users,
    CalendarDays,
    ImageIcon,
    DollarSign,
    Layers,
    FileType,
    Flag,
    FileText,
    StickyNote,
    ListChecks,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { isImageFile } from '@/lib/image-file';
import { toast } from 'sonner';
import { DatePicker } from '@/components/shared/DatePicker';
import { DateTimePicker } from '@/components/shared/DateTimePicker';
import { Badge } from '@/components/ui/badge';
import { Separator } from '@/components/ui/separator';
import { Checkbox } from '@/components/ui/checkbox';
import type {
    OrderPriority,
    IServiceStep,
    IOrderRequiredStep,
} from '@/types/order.type';

export interface OrderFormData {
    orderName: string;
    clientId: string;
    orderDate: string;
    deadline: string;
    imageQuantity: number;
    perImagePrice: number;
    totalPrice: number;
    services: string[];
    requiredSteps?: IOrderRequiredStep[];
    returnFileFormat: string;
    instruction?: string;
    priority: OrderPriority;
    contactPersonId?: string;
    notes?: string;
    imageNames?: string[];
    imageRegistryLocked?: boolean;
}

interface OrderFormProps {
    /** id applied to the <form> so an external submit button (in AppDialog's footer) can target it via the `form` attribute */
    formId: string;
    defaultValues?: OrderFormData;
    onSubmit: (data: OrderFormData) => Promise<void>;
    serverErrors?: Record<string, string[]>;
    isTelemarketer?: boolean;
    isAdmin?: boolean;
}

const selectionsFor = (requiredSteps?: IOrderRequiredStep[]) => {
    const grouped: Record<string, Set<string>> = {};
    requiredSteps?.forEach((step) => {
        if (!step.serviceId) return;
        const serviceId = String(step.serviceId);
        if (!grouped[serviceId]) grouped[serviceId] = new Set();
        grouped[serviceId].add(step.stepId || step.code);
    });
    return grouped;
};

export function OrderForm({
    formId,
    defaultValues,
    onSubmit,
    serverErrors,
    isTelemarketer,
    isAdmin,
}: OrderFormProps) {
    // Form fields local state
    const [orderName, setOrderName] = useState(defaultValues?.orderName || '');
    const [clientId, setClientId] = useState(defaultValues?.clientId || '');
    const [orderDate, setOrderDate] = useState<Date | undefined>(
        defaultValues?.orderDate ? new Date(defaultValues.orderDate) : new Date(),
    );
    const [deadline, setDeadline] = useState<Date | undefined>(
        defaultValues?.deadline ? new Date(defaultValues.deadline) : undefined,
    );
    const [imageQuantity, setImageQuantity] = useState<number>(
        defaultValues?.imageQuantity !== undefined ? defaultValues.imageQuantity : 1,
    );
    const lockedRegistry = !!defaultValues?.imageRegistryLocked;
    const [perImagePrice, setPerImagePrice] = useState<number>(
        defaultValues?.perImagePrice !== undefined ? defaultValues.perImagePrice : 0,
    );
    const [totalPrice, setTotalPrice] = useState<number>(
        defaultValues?.totalPrice !== undefined ? defaultValues.totalPrice : 0,
    );
    const [selectedServices, setSelectedServices] = useState<string[]>(
        defaultValues?.services || [],
    );
    // Per-service selected work-process step keys (keyed by serviceId -> Set of step _id/code)
    const [stepSelections, setStepSelections] = useState<Record<string, Set<string>>>(
        () => selectionsFor(defaultValues?.requiredSteps),
    );
    const [returnFileFormat, setReturnFileFormat] = useState(
        defaultValues?.returnFileFormat || '',
    );
    const [instruction, setInstruction] = useState(defaultValues?.instruction || '');
    const [priority, setPriority] = useState<OrderPriority>(
        defaultValues?.priority || 'normal',
    );
    const [contactPersonId, setContactPersonId] = useState(
        defaultValues?.contactPersonId || '',
    );
    const [notes, setNotes] = useState(defaultValues?.notes || '');
    const [imageNames, setImageNames] = useState<string[]>(defaultValues?.imageNames || []);
    const imageInputRef = useRef<HTMLInputElement>(null);
    const [newStepForService, setNewStepForService] = useState<string | null>(null);
    const [newStepName, setNewStepName] = useState('');

    // Form errors state
    const [errors, setErrors] = useState<Record<string, string>>({});

    const clearError = (field: string) => {
        if (errors[field]) {
            setErrors((prev) => {
                const copy = { ...prev };
                delete copy[field];
                return copy;
            });
        }
    };

    // Sync defaultValues if they change
    useEffect(() => {
        if (defaultValues) {
            setOrderName(defaultValues.orderName || '');
            setClientId(defaultValues.clientId || '');
            setOrderDate(defaultValues.orderDate ? new Date(defaultValues.orderDate) : new Date());
            setDeadline(defaultValues.deadline ? new Date(defaultValues.deadline) : undefined);
            setImageQuantity(defaultValues.imageQuantity !== undefined ? defaultValues.imageQuantity : 1);
            setPerImagePrice(defaultValues.perImagePrice !== undefined ? defaultValues.perImagePrice : 0);
            setTotalPrice(defaultValues.totalPrice !== undefined ? defaultValues.totalPrice : 0);
            setSelectedServices(defaultValues.services || []);
            setStepSelections(selectionsFor(defaultValues.requiredSteps));
            setReturnFileFormat(defaultValues.returnFileFormat || '');
            setInstruction(defaultValues.instruction || '');
            setPriority(defaultValues.priority || 'normal');
            setContactPersonId(defaultValues.contactPersonId || '');
            setNotes(defaultValues.notes || '');
            setImageNames(defaultValues.imageNames || []);
        }
    }, [defaultValues]);

    // Handle serverErrors
    useEffect(() => {
        if (serverErrors) {
            const mappedErrors: Record<string, string> = {};
            Object.entries(serverErrors).forEach(([key, messages]) => {
                mappedErrors[key] = messages[0];
            });
            setErrors((prev) => ({ ...prev, ...mappedErrors }));
        }
    }, [serverErrors]);

    // Pricing calculation logic
    const [priceMode, setPriceMode] = useState<'perImage' | 'total'>('perImage');

    const handleQtyChange = (val: number) => {
        setImageQuantity(val);
        clearError('imageQuantity');
        if (priceMode === 'perImage') {
            const calculatedTotal = Number((val * perImagePrice).toFixed(2));
            setTotalPrice(calculatedTotal);
            clearError('totalPrice');
        } else {
            if (val > 0) {
                const calculatedPerImage = Number((totalPrice / val).toFixed(2));
                setPerImagePrice(calculatedPerImage);
                clearError('perImagePrice');
            }
        }
    };

    const changeImageNames = (names: string[]) => {
        setImageNames(names);
        handleQtyChange(names.length || 1);
        clearError('imageNames');
    };

    const addImageFiles = (files: File[]) => {
        const images = files.filter(isImageFile);
        if (images.length !== files.length) toast.info(`${files.length - images.length} non-image file(s) ignored.`);
        if (images.length) changeImageNames([...new Set([...imageNames, ...images.map((file) => file.name)])]);
    };

    const handlePerImagePriceChange = (val: number) => {
        setPriceMode('perImage');
        setPerImagePrice(val);
        clearError('perImagePrice');
        const calculatedTotal = Number((imageQuantity * val).toFixed(2));
        setTotalPrice(calculatedTotal);
        clearError('totalPrice');
    };

    const handleTotalPriceChange = (val: number) => {
        setPriceMode('total');
        setTotalPrice(val);
        clearError('totalPrice');
        if (imageQuantity > 0) {
            const calculatedPerImage = Number((val / imageQuantity).toFixed(2));
            setPerImagePrice(calculatedPerImage);
            clearError('perImagePrice');
        }
    };

    const [isNewServiceMode, setIsNewServiceMode] = useState(false);
    const [isNewFormatMode, setIsNewFormatMode] = useState(false);
    const [newServiceName, setNewServiceName] = useState('');
    const [newServiceDescription, setNewServiceDescription] = useState('');
    const [newServiceSteps, setNewServiceSteps] = useState('');
    const [newFormatName, setNewFormatName] = useState('');
    const [newFormatExtension, setNewFormatExtension] = useState('');
    const [showAllServices, setShowAllServices] = useState(false);
    const [serviceSearchInput, setServiceSearchInput] = useState('');
    const [debouncedServiceSearch, setDebouncedServiceSearch] = useState('');
    const [openClient, setOpenClient] = useState(false);

    // Queries
    const { data: servicesData, isLoading: isLoadingServices } =
        useGetServicesQuery({ isActive: true, limit: 1000 });
    const { data: assignedServices, isLoading: isLoadingAssigned } =
        useGetAssignedServicesQuery(clientId, { skip: !clientId });
    const { data: formatsData, isLoading: isLoadingFormats } =
        useGetReturnFileFormatsQuery({ isActive: true });
    const { data: clientsData, isLoading: isLoadingClients } =
        useGetAllClientsQuery({ status: 'active' });

    // Mutations
    const [createService, { isLoading: isCreatingService }] =
        useCreateServiceMutation();
    const [updateService, { isLoading: isAddingStep }] = useUpdateServiceMutation();
    const [createFormat, { isLoading: isCreatingFormat }] =
        useCreateReturnFileFormatMutation();

    const allServices = useMemo(() => servicesData?.data || [], [servicesData]);
    const formats = useMemo(() => formatsData?.data || [], [formatsData]);
    const clients = useMemo(() => clientsData || [], [clientsData]);

    const showPrices = useMemo(() => {
        if (isAdmin || isTelemarketer) return true;
        const selectedClient = clients.find((c: any) => c._id === clientId);
        return selectedClient?.clientId === 'WB_1003_50';
    }, [isAdmin, isTelemarketer, clients, clientId]);

    const services = useMemo(() => {
        if (!clientId || showAllServices) return allServices;
        if (assignedServices && assignedServices.length > 0) {
            return assignedServices;
        }
        return allServices;
    }, [clientId, showAllServices, assignedServices, allServices]);

    const selectedClient = useMemo(() => {
        return clients.find((c) => c._id === clientId);
    }, [clientId, clients]);

    const teamMembers = selectedClient?.teamMembers || [];
    const hasAssignedServices = assignedServices && assignedServices.length > 0;

    useEffect(() => {
        const timer = setTimeout(() => {
            setDebouncedServiceSearch(serviceSearchInput);
        }, 300);
        return () => clearTimeout(timer);
    }, [serviceSearchInput]);

    const filteredServices = useMemo(() => {
        if (!debouncedServiceSearch.trim()) return services;
        const searchLower = debouncedServiceSearch.toLowerCase();
        return services.filter((service: any) => {
            const name = service.serviceDetails?.name || service.name || '';
            return name.toLowerCase().includes(searchLower);
        });
    }, [services, debouncedServiceSearch]);

    const getStepKey = (step: IServiceStep) => step._id || step.code;

    const handleStepToggle = (serviceId: string, stepKey: string) => {
        if (lockedRegistry) return;
        setStepSelections((prev) => {
            const next = { ...prev };
            const set = new Set(next[serviceId] || []);
            if (set.has(stepKey)) {
                set.delete(stepKey);
            } else {
                set.add(stepKey);
            }
            next[serviceId] = set;
            return next;
        });
        clearError('requiredSteps');
    };

    const handleServiceToggle = (serviceId: string) => {
        if (lockedRegistry) return;
        const isRemoving = selectedServices.includes(serviceId);

        const newSelectedServices = isRemoving
            ? selectedServices.filter((id) => id !== serviceId)
            : [...selectedServices, serviceId];

        setStepSelections((prev) => {
            const next = { ...prev };
            if (isRemoving) {
                delete next[serviceId];
                return next;
            }
            const svc = allServices.find((s) => s._id === serviceId);
            if (svc?.steps && svc.steps.length > 0) {
                next[serviceId] = new Set(svc.steps.map(getStepKey));
            }
            return next;
        });

        let totalPerImagePrice = 0;
        let hasAnyConfiguredPrice = false;

        newSelectedServices.forEach((id) => {
            let priceToAdd = 0;
            let foundPrice = false;

            // 1. Check from assignedServices query (RTK Query result for this client)
            if (assignedServices && assignedServices.length > 0) {
                const assigned = assignedServices.find(
                    (s: any) =>
                        s.service === id ||
                        s.serviceDetails?._id === id ||
                        s._id === id
                );
                if (
                    assigned &&
                    assigned.price !== undefined &&
                    assigned.price !== null
                ) {
                    priceToAdd = Number(assigned.price);
                    foundPrice = true;
                }
            }

            // 2. Check from selectedClient.assignedServicesDetails
            if (!foundPrice && selectedClient?.assignedServicesDetails) {
                const assignedServiceDetails =
                    selectedClient.assignedServicesDetails.find(
                        (s: any) =>
                            s.service === id ||
                            s.serviceDetails?._id === id ||
                            s._id === id
                    );
                if (
                    assignedServiceDetails &&
                    assignedServiceDetails.price !== undefined &&
                    assignedServiceDetails.price !== null
                ) {
                    priceToAdd = Number(assignedServiceDetails.price);
                    foundPrice = true;
                }
            }

            // 3. Check from selectedClient.assignedServices
            if (!foundPrice && selectedClient?.assignedServices) {
                const assigned = (selectedClient.assignedServices as any[]).find(
                    (s: any) => {
                        const svcId =
                            typeof s.service === 'object' && s.service !== null
                                ? s.service._id
                                : s.service;
                        return svcId === id || s._id === id;
                    }
                );
                if (
                    assigned &&
                    assigned.price !== undefined &&
                    assigned.price !== null
                ) {
                    priceToAdd = Number(assigned.price);
                    foundPrice = true;
                }
            }

            // 4. Fallback to global catalog service price
            if (!foundPrice) {
                const defaultService = allServices.find(
                    (s: any) => s._id === id
                );
                if (
                    defaultService &&
                    defaultService.price !== undefined &&
                    defaultService.price !== null
                ) {
                    priceToAdd = Number(defaultService.price);
                    if (priceToAdd > 0) {
                        foundPrice = true;
                    }
                }
            }

            if (foundPrice || priceToAdd > 0) {
                hasAnyConfiguredPrice = true;
            }
            totalPerImagePrice += priceToAdd;
        });

        if (showPrices) {
            if (newSelectedServices.length === 0) {
                handlePerImagePriceChange(0);
            } else if (hasAnyConfiguredPrice || totalPerImagePrice > 0) {
                handlePerImagePriceChange(totalPerImagePrice);
            }
            // Note: If no price is configured (price is 0) and user had already entered a custom price,
            // we preserve their manually entered price instead of wiping it out.
        }

        setSelectedServices(newSelectedServices);
        clearError('services');
    };

    const handleCreateService = async () => {
        if (lockedRegistry) return;
        if (!newServiceName.trim()) {
            toast.error('Service name is required');
            return;
        }
        const stepNames = [...new Set(newServiceSteps.split(/[,\n]/).map((name) => name.trim()).filter(Boolean))];
        if (!stepNames.length) {
            toast.error('Add at least one micro-service');
            return;
        }
        try {
            const result = await createService({
                name: newServiceName,
                description: newServiceDescription,
                steps: stepNames.map((name, index) => ({ name, code: `STEP_${index + 1}`, order: index })),
            }).unwrap();
            toast.success('Service created successfully');
            setSelectedServices((prev) => [...prev, result.data._id]);
            setStepSelections((prev) => ({ ...prev,
                [result.data._id]: new Set((result.data.steps || []).map(getStepKey)),
            }));
            clearError('services');
            setNewServiceName('');
            setNewServiceDescription('');
            setNewServiceSteps('');
            setIsNewServiceMode(false);
        } catch (error: unknown) {
            const err = error as { data?: { message?: string } };
            toast.error(err?.data?.message || 'Failed to create service');
        }
    };

    const handleAddStep = async (serviceId: string) => {
        const svc = allServices.find((service) => service._id === serviceId);
        const name = newStepName.trim();
        if (!svc || !name) return;
        if (svc.steps?.some((step) => step.name.toLowerCase() === name.toLowerCase())) {
            toast.error('This work process already exists');
            return;
        }
        const baseCode = name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') || 'step';
        let code = baseCode;
        for (let suffix = 2; svc.steps?.some((step) => step.code === code); suffix++) code = `${baseCode}_${suffix}`;
        try {
            const result = await updateService({ id: serviceId, data: {
                steps: [...(svc.steps || []), { name, code, order: svc.steps?.length || 0 }],
            } }).unwrap();
            const added = result.data.steps?.find((step) => step.code === code && step.name === name);
            if (added) setStepSelections((previous) => ({
                ...previous,
                [serviceId]: new Set([...(previous[serviceId] || []), getStepKey(added)]),
            }));
            setNewStepForService(null);
            setNewStepName('');
            clearError('requiredSteps');
            toast.success('Work process added');
        } catch (error: unknown) {
            const err = error as { data?: { message?: string } };
            toast.error(err?.data?.message || 'Could not add work process');
        }
    };

    const handleCreateFormat = async () => {
        if (!newFormatName.trim() || !newFormatExtension.trim()) {
            toast.error('Format name and extension are required');
            return;
        }
        try {
            const result = await createFormat({
                name: newFormatName,
                extension: newFormatExtension,
            }).unwrap();
            toast.success('File format created successfully');
            setReturnFileFormat(result.data._id);
            clearError('returnFileFormat');
            setNewFormatName('');
            setNewFormatExtension('');
            setIsNewFormatMode(false);
        } catch (error: unknown) {
            const err = error as { data?: { message?: string } };
            toast.error(err?.data?.message || 'Failed to create file format');
        }
    };

    // Services (from the full catalog) that have a work-process step list and are selected
    const servicesWithSteps = useMemo(
        () =>
            selectedServices
                .map((id) => allServices.find((s) => s._id === id))
                .filter(
                    (svc): svc is (typeof allServices)[number] =>
                        !!svc?.steps?.length,
                ),
        [selectedServices, allServices],
    );

    // Builds the requiredSteps payload from the current step selections.
    // Always computed explicitly (mirroring the backend's own fallback for
    // step-less services) so edits reliably overwrite any stale steps left
    // over from a previous service selection.
    const buildRequiredSteps = (): IOrderRequiredStep[] => {
        const result: IOrderRequiredStep[] = [];
        selectedServices.forEach((id) => {
            const svc = allServices.find((s) => s._id === id);
            if (!svc) return;
            if (svc.steps && svc.steps.length > 0) {
                const selectedKeys = stepSelections[id] || new Set<string>();
                svc.steps.forEach((step) => {
                    if (selectedKeys.has(getStepKey(step))) {
                        result.push({
                            stepId: step._id,
                            name: step.name,
                            code: step.code,
                            serviceId: svc._id,
                            order: step.order || 0,
                        });
                    }
                });
            } else {
                result.push({
                    stepId: svc._id,
                    name: svc.name,
                    code: svc.name.toLowerCase().replace(/\s+/g, '_'),
                    serviceId: svc._id,
                    order: 0,
                });
            }
        });
        return result;
    };

    // Manual Zod validation
    const validateForm = (): boolean => {
        const payload = {
            orderName,
            clientId,
            orderDate: orderDate ? format(orderDate, 'yyyy-MM-dd') : '',
            deadline: deadline ? deadline.toISOString() : '',
            imageQuantity,
            ...(!defaultValues ? { imageNames } : {}),
            perImagePrice,
            totalPrice,
            services: selectedServices,
            returnFileFormat,
            instruction: instruction || undefined,
            priority,
            contactPersonId: contactPersonId || undefined,
            notes: notes || undefined,
        };

        const result = (defaultValues ? updateOrderSchema : createOrderSchema).safeParse(payload);
        if (!result.success) {
            const fieldErrors: Record<string, string> = {};
            result.error.issues.forEach((issue) => {
                const path = issue.path[0] as string;
                if (!fieldErrors[path]) {
                    fieldErrors[path] = issue.message;
                }
            });
            setErrors(fieldErrors);
            return false;
        }

        const missingStepsService = !lockedRegistry && servicesWithSteps.find(
            (svc) => (stepSelections[svc._id]?.size || 0) === 0,
        );
        if (missingStepsService) {
            setErrors({
                requiredSteps: `Select at least one work-process step for "${missingStepsService.name}"`,
            });
            return false;
        }
        const serviceWithoutMicroServices = !lockedRegistry && selectedServices.find((id) => !allServices.find((svc) => svc._id === id)?.steps?.length);
        if (serviceWithoutMicroServices) {
            setErrors({ requiredSteps: 'Each selected service needs a work process. Use + below to add one.' });
            return false;
        }

        if (!defaultValues && imageNames.length > 0 && imageNames.length !== imageQuantity) {
            setErrors({ imageNames: `Add exactly ${imageQuantity} image files (${imageNames.length} selected).` });
            return false;
        }

        setErrors({});
        return true;
    };

    const handleFormSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        
        const isValid = validateForm();
        if (!isValid) {
            toast.error('Please fix the validation errors in the form.');
            return;
        }

        onSubmit({
            orderName,
            clientId,
            orderDate: orderDate ? format(orderDate, 'yyyy-MM-dd') : '',
            deadline: deadline ? deadline.toISOString() : '',
            imageQuantity,
            perImagePrice,
            totalPrice,
            services: selectedServices,
            requiredSteps: lockedRegistry ? defaultValues?.requiredSteps : buildRequiredSteps(),
            returnFileFormat,
            instruction,
            priority,
            contactPersonId: contactPersonId || undefined,
            notes,
            imageNames: defaultValues ? undefined : imageNames,
        });
    };

    return (
        <form id={formId} onSubmit={handleFormSubmit} className="space-y-5">
                    {lockedRegistry && <p className="rounded-md border p-3 text-sm text-muted-foreground">This order's client, image count and work process are fixed because its filenames are registered. You can still update its other details.</p>}
                    {!defaultValues && <div className="space-y-2">
                        <Label>Order image files <span className="text-muted-foreground">(optional)</span></Label>
                        <input ref={imageInputRef} type="file" accept="image/*,.psd,.psb,.ai,.eps,.dng,.cr2,.nef,.arw" multiple className="hidden" onChange={(event) => {
                            addImageFiles(Array.from(event.target.files || []));
                            event.target.value = '';
                        }} />
                        <div role="button" tabIndex={0} onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); imageInputRef.current?.click(); } }} onClick={() => imageInputRef.current?.click()} onDragOver={(event) => event.preventDefault()} onDrop={(event) => {
                            event.preventDefault();
                            addImageFiles(Array.from(event.dataTransfer.files));
                        }} className="rounded-md border border-dashed p-5 text-center text-sm text-muted-foreground cursor-pointer">
                            Drop image files here or click to choose files. If no files are added, you can select the order manually in Production. Only filenames are registered; production files must match each full name and extension exactly.
                        </div>
                        <div className="flex items-center justify-between text-xs text-muted-foreground"><span>{imageNames.length} / {imageQuantity} filenames added</span><Button type="button" size="sm" variant="ghost" onClick={() => changeImageNames([])}>Clear</Button></div>
                        <div className="max-h-28 overflow-auto text-xs">{imageNames.map((name, index) => <div key={`${name}-${index}`} className="flex justify-between py-0.5"><span>{index + 1}. {name}</span><button type="button" aria-label={`Remove ${name}`} onClick={() => changeImageNames(imageNames.filter((_, i) => i !== index))}><X className="h-3 w-3" /></button></div>)}</div>
                        {errors.imageNames && <p className="text-xs text-destructive">{errors.imageNames}</p>}
                    </div>}
                    {/* Order Name */}
                    <div className="space-y-2">
                        <Label className="text-sm font-medium flex items-center gap-2">
                            <Package className="h-3.5 w-3.5 text-muted-foreground" />
                            Order Name <span className="text-destructive">*</span>
                        </Label>
                        <Input
                            value={orderName}
                            onChange={(e) => {
                                setOrderName(e.target.value);
                                clearError('orderName');
                            }}
                            placeholder="e.g. Product Photo Editing Batch 1"
                            className="h-10"
                        />
                        {errors.orderName && (
                            <p className="text-xs text-destructive">
                                {errors.orderName}
                            </p>
                        )}
                    </div>

                    {/* Client Select */}
                    <div className="space-y-2">
                        <Label className="text-sm font-medium flex items-center gap-2">
                            <Users className="h-3.5 w-3.5 text-muted-foreground" />
                            Client <span className="text-destructive">*</span>
                        </Label>
                        <Popover open={openClient} onOpenChange={setOpenClient}>
                            <PopoverTrigger asChild>
                                <Button
                                    variant="outline"
                                    role="combobox"
                                    type="button"
                                    aria-expanded={openClient}
                                    className="w-full justify-between h-10 font-normal"
                                    disabled={isLoadingClients || lockedRegistry}
                                >
                                    <span
                                        className={cn(
                                            'truncate',
                                            !clientId && 'text-muted-foreground',
                                        )}
                                    >
                                        {clientId
                                            ? clients.find(
                                                  (c: { _id: string }) =>
                                                      c._id === clientId,
                                              )?.name
                                            : 'Select client...'}
                                    </span>
                                    <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
                                </Button>
                            </PopoverTrigger>
                            <PopoverContent
                                className="p-0"
                                style={{
                                    width: 'var(--radix-popover-trigger-width)',
                                }}
                            >
                                <Command>
                                    <CommandInput placeholder="Search client..." />
                                    <CommandList>
                                        <CommandEmpty>
                                            No client found.
                                        </CommandEmpty>
                                        <CommandGroup>
                                            {clients.map((client) => (
                                                <CommandItem
                                                    key={client._id}
                                                    value={client.name}
                                                    keywords={[
                                                        client.name,
                                                        client.clientId,
                                                    ]}
                                                    onSelect={() => {
                                                        const switchingClient = !!clientId && clientId !== client._id;
                                                        setClientId(client._id);
                                                        clearError('clientId');
                                                        setContactPersonId('');
                                                        if (switchingClient) {
                                                            setSelectedServices([]);
                                                            setStepSelections({});
                                                            clearError('services');
                                                            toast.info('Client changed. Select services and work steps again.');
                                                        }
                                                        setOpenClient(false);
                                                        if (!selectedServices.length || switchingClient) setShowAllServices(false);
                                                    }}
                                                >
                                                    <Check
                                                        className={cn(
                                                            'mr-2 h-4 w-4',
                                                            clientId ===
                                                                client._id
                                                                ? 'opacity-100'
                                                                : 'opacity-0',
                                                        )}
                                                    />
                                                    {client.name}
                                                </CommandItem>
                                            ))}
                                        </CommandGroup>
                                    </CommandList>
                                </Command>
                            </PopoverContent>
                        </Popover>
                        {errors.clientId && (
                            <p className="text-xs text-destructive">
                                {errors.clientId}
                            </p>
                        )}
                    </div>

                    {/* Contact Person */}
                    {clientId && teamMembers.length > 0 && (
                        <div className="space-y-2 animate-in fade-in slide-in-from-top-1">
                            <Label className="text-sm font-medium">
                                Team Member
                            </Label>
                            <Select
                                value={contactPersonId || '_none'}
                                onValueChange={(value) => {
                                    setContactPersonId(value === '_none' ? '' : value);
                                    clearError('contactPersonId');
                                }}
                            >
                                <SelectTrigger className="h-10">
                                    <SelectValue placeholder="Select team member" />
                                </SelectTrigger>
                                <SelectContent>
                                    <SelectItem value="_none">None</SelectItem>
                                    {teamMembers.map((member) => (
                                        <SelectItem
                                            key={member._id}
                                            value={member._id!}
                                        >
                                            {member.name}{' '}
                                            {member.designation
                                                ? `(${member.designation})`
                                                : ''}
                                        </SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                        </div>
                    )}

                    <Separator />

                    {/* Date & Deadline Row */}
                    <div className="grid grid-cols-2 gap-4">
                        <div className="space-y-2">
                            <Label className="text-sm font-medium flex items-center gap-2">
                                <CalendarDays className="h-3.5 w-3.5 text-muted-foreground" />
                                Order Date{' '}
                                <span className="text-destructive">*</span>
                            </Label>
                            <DatePicker
                                value={orderDate}
                                onChange={(date) => {
                                    setOrderDate(date);
                                    clearError('orderDate');
                                }}
                                placeholder="Select order date"
                            />
                            {errors.orderDate && (
                                <p className="text-xs text-destructive">
                                    {errors.orderDate}
                                </p>
                            )}
                        </div>

                        <div className="space-y-2">
                            <Label className="text-sm font-medium flex items-center gap-2">
                                <CalendarDays className="h-3.5 w-3.5 text-muted-foreground" />
                                Deadline{' '}
                                <span className="text-destructive">*</span>
                            </Label>
                            <DateTimePicker
                                value={deadline}
                                onChange={(date) => {
                                    setDeadline(date);
                                    clearError('deadline');
                                }}
                                placeholder="Select deadline"
                                minDate={orderDate}
                            />
                            {errors.deadline && (
                                <p className="text-xs text-destructive">
                                    {errors.deadline}
                                </p>
                            )}
                        </div>
                    </div>

                    {/* Quantity & Pricing Row */}
                    <div className="grid grid-cols-3 gap-4">
                        <div className="space-y-2">
                            <Label className="text-sm font-medium flex items-center gap-2">
                                <ImageIcon className="h-3.5 w-3.5 text-muted-foreground" />
                                Quantity{' '}
                                <span className="text-destructive">*</span>
                            </Label>
                            <Input
                                type="number"
                                min="1"
                                disabled={lockedRegistry}
                                className="h-10"
                                value={imageQuantity}
                                onChange={(e) => handleQtyChange(Number(e.target.value) || 0)}
                            />
                            {errors.imageQuantity && (
                                <p className="text-xs text-destructive">
                                    {errors.imageQuantity}
                                </p>
                            )}
                        </div>

                        {showPrices && (
                            <>
                                <div className="space-y-2">
                                    <Label className="text-sm font-medium flex items-center gap-2">
                                        <DollarSign className="h-3.5 w-3.5 text-muted-foreground" />
                                        Per Image ($)
                                    </Label>
                                    <Input
                                        type="number"
                                        step="any"
                                        min="0"
                                        className="h-10"
                                        value={perImagePrice || ''}
                                        onChange={(e) => handlePerImagePriceChange(Number(e.target.value) || 0)}
                                    />
                                    {errors.perImagePrice && (
                                        <p className="text-xs text-destructive">
                                            {errors.perImagePrice}
                                        </p>
                                    )}
                                </div>

                                <div className="space-y-2">
                                    <Label className="text-sm font-medium flex items-center gap-2">
                                        <DollarSign className="h-3.5 w-3.5 text-muted-foreground" />
                                        Total ($)
                                    </Label>
                                    <Input
                                        type="number"
                                        step="0.01"
                                        min="0"
                                        className="h-10"
                                        value={totalPrice || ''}
                                        onChange={(e) => handleTotalPriceChange(Number(e.target.value) || 0)}
                                    />
                                    {errors.totalPrice && (
                                        <p className="text-xs text-destructive">
                                            {errors.totalPrice}
                                        </p>
                                    )}
                                </div>
                            </>
                        )}
                    </div>

                    <Separator />

                    {/* Services */}
                    <div className="space-y-3">
                        <div className="flex items-center justify-between">
                            <Label className="text-sm font-medium flex items-center gap-2">
                                <Layers className="h-3.5 w-3.5 text-muted-foreground" />
                                Services{' '}
                                <span className="text-destructive">*</span>
                                {clientId && hasAssignedServices && (
                                    <Badge
                                        variant={
                                            showAllServices
                                                ? 'outline'
                                                : 'secondary'
                                        }
                                        className="text-[10px] cursor-pointer ml-1"
                                        onClick={() =>
                                            setShowAllServices(!showAllServices)
                                        }
                                    >
                                        <Filter className="h-3 w-3 mr-1" />
                                        {showAllServices
                                            ? 'Showing All'
                                            : 'Assigned'}
                                    </Badge>
                                )}
                            </Label>
                            <Button
                                type="button"
                                variant={
                                    isNewServiceMode ? 'secondary' : 'outline'
                                }
                                size="sm"
                                className="h-7 text-xs"
                                onClick={() =>
                                    setIsNewServiceMode(!isNewServiceMode)
                                }
                                disabled={lockedRegistry}
                            >
                                {isNewServiceMode ? (
                                    <>
                                        <X className="h-3 w-3" /> Cancel
                                    </>
                                ) : (
                                    <>
                                        <Plus className="h-3 w-3" /> New
                                    </>
                                )}
                            </Button>
                        </div>

                        {isNewServiceMode && (
                            <div className="p-3 border rounded-lg bg-muted/30 space-y-3 animate-in fade-in slide-in-from-top-2">
                                <Input
                                    value={newServiceName}
                                    onChange={(e) =>
                                        setNewServiceName(e.target.value)
                                    }
                                    placeholder="Service name"
                                    className="h-9"
                                />
                                <Textarea
                                    value={newServiceDescription}
                                    onChange={(e) =>
                                        setNewServiceDescription(e.target.value)
                                    }
                                    placeholder="Description (optional)"
                                    rows={2}
                                    className="resize-none"
                                />
                                <Textarea
                                    value={newServiceSteps}
                                    onChange={(e) => setNewServiceSteps(e.target.value)}
                                    placeholder="Micro-services (one per line or comma separated), e.g. Path, Retouch, Resize"
                                    rows={3}
                                />
                                <div className="flex justify-end">
                                    <Button
                                        type="button"
                                        onClick={handleCreateService}
                                        disabled={isCreatingService}
                                        size="sm"
                                        className="h-8"
                                    >
                                        {isCreatingService && (
                                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                        )}
                                        Create
                                    </Button>
                                </div>
                            </div>
                        )}

                        <Input
                            placeholder="Search services..."
                            value={serviceSearchInput}
                            onChange={(e) =>
                                setServiceSearchInput(e.target.value)
                            }
                            className="h-9"
                        />

                        {isLoadingServices ||
                        (clientId && isLoadingAssigned) ? (
                            <div className="flex items-center justify-center p-6 border rounded-md">
                                <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
                            </div>
                        ) : (
                            <div className="grid grid-cols-2 gap-1.5 p-3 border rounded-md max-h-36 overflow-y-auto">
                                {filteredServices.length === 0 ? (
                                    <p className="text-sm text-muted-foreground col-span-2 text-center py-4">
                                        No services found
                                    </p>
                                ) : (
                                    filteredServices.map((service: any) => {
                                        const serviceId = service.service || service._id;
                                        const serviceName = service.serviceDetails?.name || service.name || 'Unknown Service';
                                        return (
                                        <div
                                            key={serviceId}
                                            role="button"
                                            tabIndex={0}
                                            className={cn(
                                                'flex items-center gap-2 px-2 py-1.5 rounded-md cursor-pointer transition-colors outline-none focus-visible:bg-accent',
                                                selectedServices.includes(
                                                    serviceId,
                                                )
                                                    ? 'bg-primary/5'
                                                    : 'hover:bg-accent',
                                            )}
                                            onClick={() =>
                                                handleServiceToggle(serviceId)
                                            }
                                            onKeyDown={(e) => {
                                                if (e.key === 'Enter' || e.key === ' ') {
                                                    e.preventDefault();
                                                    handleServiceToggle(serviceId);
                                                }
                                            }}
                                        >
                                            <div
                                                className={cn(
                                                    'h-4 w-4 shrink-0 rounded-[4px] border flex items-center justify-center transition-colors',
                                                    selectedServices.includes(serviceId)
                                                        ? 'bg-primary border-primary text-primary-foreground'
                                                        : 'border-input bg-background',
                                                )}
                                            >
                                                {selectedServices.includes(serviceId) && (
                                                    <Check className="h-3 w-3 stroke-[3]" />
                                                )}
                                            </div>
                                            <span className="text-sm truncate">
                                                {serviceName}
                                            </span>
                                        </div>
                                    )})
                                )}
                            </div>
                        )}
                        {errors.services && (
                            <p className="text-xs text-destructive">
                                {errors.services}
                            </p>
                        )}
                    </div>

                    {/* Work Process (per-service step checklist) */}
                    {selectedServices.length > 0 && (
                        <div className="space-y-3">
                            <Label className="text-sm font-medium flex items-center gap-2">
                                <ListChecks className="h-3.5 w-3.5 text-muted-foreground" />
                                Work Process
                                <span className="text-muted-foreground font-normal text-xs">
                                    (steps needed to complete this order)
                                </span>
                            </Label>

                            <div className="space-y-3 p-3 border rounded-md max-h-56 overflow-y-auto">
                                {selectedServices.map((serviceId) => allServices.find((svc) => svc._id === serviceId)).filter((svc): svc is (typeof allServices)[number] => !!svc).map((svc) => {
                                    const selectedKeys =
                                        stepSelections[svc._id] || new Set<string>();
                                    return (
                                        <div key={svc._id} className="space-y-1.5">
                                            <div className="flex items-center justify-between gap-2">
                                                <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">{svc.name}</p>
                                                {!lockedRegistry && <Button type="button" size="icon" variant="outline" className="size-7" aria-label={`Add work process to ${svc.name}`} onClick={() => { setNewStepForService(svc._id); setNewStepName(''); }}><Plus className="size-4" /></Button>}
                                            </div>
                                            {!svc.steps?.length && <p className="text-xs text-muted-foreground">No work process yet. Use + to add one.</p>}
                                            {newStepForService === svc._id && <div className="flex gap-2">
                                                <Input aria-label={`New work process for ${svc.name}`} placeholder="E.g. Path, Retouch, Resize" value={newStepName} onChange={(event) => setNewStepName(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); void handleAddStep(svc._id); } }} />
                                                <Button type="button" size="sm" disabled={!newStepName.trim() || isAddingStep} onClick={() => void handleAddStep(svc._id)}>Add</Button>
                                            </div>}
                                            <div className="grid grid-cols-2 gap-1">
                                                {[...(svc.steps || [])]
                                                    .sort(
                                                        (a: IServiceStep, b: IServiceStep) =>
                                                            (a.order || 0) - (b.order || 0),
                                                    )
                                                    .map((step: IServiceStep) => {
                                                        const key = getStepKey(step);
                                                        const checked = selectedKeys.has(key);
                                                        return (
                                                            <label
                                                                key={key}
                                                                className="flex items-center gap-2 px-2 py-1 rounded-md hover:bg-accent cursor-pointer text-sm"
                                                            >
                                                                <Checkbox
                                                                    checked={checked}
                                                                    onCheckedChange={() =>
                                                                        handleStepToggle(svc._id, key)
                                                                    }
                                                                />
                                                                <span className="truncate">
                                                                    {step.name}
                                                                </span>
                                                            </label>
                                                        );
                                                    })}
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                            {errors.requiredSteps && (
                                <p className="text-xs text-destructive">
                                    {errors.requiredSteps}
                                </p>
                            )}
                        </div>
                    )}

                    {/* Return File Format & Priority Row */}
                    <div className="grid grid-cols-2 gap-4">
                        <div className="space-y-2">
                            <div className="flex items-center justify-between">
                                <Label className="text-sm font-medium flex items-center gap-2">
                                    <FileType className="h-3.5 w-3.5 text-muted-foreground" />
                                    File Format{' '}
                                    <span className="text-destructive">*</span>
                                </Label>
                                <Button
                                    type="button"
                                    variant={
                                        isNewFormatMode ? 'secondary' : 'outline'
                                    }
                                    size="sm"
                                    className="h-6 text-[10px] px-2"
                                    onClick={() =>
                                        setIsNewFormatMode(!isNewFormatMode)
                                    }
                                >
                                    {isNewFormatMode ? (
                                        <X className="h-3 w-3" />
                                    ) : (
                                        <Plus className="h-3 w-3" />
                                    )}
                                </Button>
                            </div>

                            {isNewFormatMode && (
                                <div className="p-3 border rounded-lg bg-muted/30 space-y-2 animate-in fade-in slide-in-from-top-2">
                                    <Input
                                        value={newFormatName}
                                        onChange={(e) =>
                                            setNewFormatName(e.target.value)
                                        }
                                        placeholder="Format name"
                                        className="h-8 text-sm"
                                    />
                                    <Input
                                        value={newFormatExtension}
                                        onChange={(e) =>
                                            setNewFormatExtension(e.target.value)
                                        }
                                        placeholder="Extension (e.g. jpg)"
                                        className="h-8 text-sm"
                                    />
                                    <Button
                                        type="button"
                                        onClick={handleCreateFormat}
                                        disabled={isCreatingFormat}
                                        size="sm"
                                        className="h-7 text-xs w-full"
                                    >
                                        {isCreatingFormat && (
                                            <Loader2 className="h-3 w-3 animate-spin" />
                                        )}
                                        Create
                                    </Button>
                                </div>
                            )}

                            <Select
                                value={returnFileFormat}
                                onValueChange={(value) => {
                                    setReturnFileFormat(value);
                                    clearError('returnFileFormat');
                                }}
                                disabled={isLoadingFormats}
                            >
                                <SelectTrigger className="h-10">
                                    <SelectValue placeholder="Select format" />
                                </SelectTrigger>
                                <SelectContent>
                                    {formats.map((fmt) => (
                                        <SelectItem
                                            key={fmt._id}
                                            value={fmt._id}
                                        >
                                            {fmt.name} (.{fmt.extension})
                                        </SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                            {errors.returnFileFormat && (
                                <p className="text-xs text-destructive">
                                    {errors.returnFileFormat}
                                </p>
                            )}
                        </div>

                        <div className="space-y-2">
                            <Label className="text-sm font-medium flex items-center gap-2">
                                <Flag className="h-3.5 w-3.5 text-muted-foreground" />
                                Priority
                            </Label>
                            <Select
                                value={priority}
                                onValueChange={(value) => setPriority(value as OrderPriority)}
                            >
                                <SelectTrigger className="h-10">
                                    <SelectValue placeholder="Select priority" />
                                </SelectTrigger>
                                <SelectContent>
                                    <SelectItem value="low">Low</SelectItem>
                                    <SelectItem value="normal">
                                        Normal
                                    </SelectItem>
                                    <SelectItem value="high">High</SelectItem>
                                    <SelectItem value="urgent">
                                        Urgent
                                    </SelectItem>
                                </SelectContent>
                            </Select>
                        </div>
                    </div>

                    <Separator />

                    {/* Instructions */}
                    <div className="space-y-2">
                        <Label className="text-sm font-medium flex items-center gap-2">
                            <FileText className="h-3.5 w-3.5 text-muted-foreground" />
                            Instructions
                            <span className="text-muted-foreground font-normal text-xs">
                                (optional)
                            </span>
                        </Label>
                        <Textarea
                            value={instruction}
                            onChange={(e) => {
                                setInstruction(e.target.value);
                                clearError('instruction');
                            }}
                            placeholder="Special instructions for this order..."
                            rows={3}
                            className="resize-none"
                        />
                        {errors.instruction && (
                            <p className="text-xs text-destructive">
                                {errors.instruction}
                            </p>
                        )}
                    </div>

                    {/* Notes */}
                    <div className="space-y-2">
                        <Label className="text-sm font-medium flex items-center gap-2">
                            <StickyNote className="h-3.5 w-3.5 text-muted-foreground" />
                            Internal Notes
                            <span className="text-muted-foreground font-normal text-xs">
                                (optional)
                            </span>
                        </Label>
                        <Textarea
                            value={notes}
                            onChange={(e) => {
                                setNotes(e.target.value);
                                clearError('notes');
                            }}
                            placeholder="Internal notes (not visible to client)..."
                            rows={2}
                            className="resize-none"
                        />
                        {errors.notes && (
                            <p className="text-xs text-destructive">
                                {errors.notes}
                            </p>
                        )}
                    </div>
        </form>
    );
}
