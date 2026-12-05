'use client';
import { ScrollBox } from '@/components/shared/scroll-box';
import { useState, useEffect } from 'react';
import { useDropzone } from 'react-dropzone';
import { isImageFile } from '@/lib/image-file';
import { cn } from '@/lib/utils';
import {
    classifyProductionSelection,
    isProductionImageBlocked,
    productionImageStem,
    unavailableImageReasons,
} from '@/lib/production-image-selection';
import { getWorkBatchProgress } from '@/lib/work-batch-progress';
import { toast } from 'sonner';
import {
    Card,
    CardContent,
    CardHeader,
    CardTitle,
    CardDescription,
} from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Skeleton } from '@/components/ui/skeleton';
import {
    Dialog,
    DialogContent,
    DialogHeader,
    DialogTitle,
    DialogDescription,
    DialogFooter,
} from '@/components/ui/dialog';
import { Alert, AlertTitle, AlertDescription } from '@/components/ui/alert';
import {
    Play,
    Pause,
    UploadCloud,
    ArrowRight,
    CheckCircle2,
    LockKeyhole,
    X,
    History,
    FileImage,
} from 'lucide-react';
import { OrderPicker } from './order-picker';
import { ProductionActivity } from './production-activity';
import { useProductionAccess } from '@/hooks/use-production-access';
import { Role } from '@/constants/role';
import { useSocket } from '@/contexts/SocketContext';
import {
    resolveOrderSteps,
    type ISanitizedProductionOrder,
    type IProductionWorkSession,
} from '@/types/production.type';
import {
    useGetActiveSessionQuery,
    useGetHeldWorkSessionsQuery,
    useGetOrderImagesQuery,
    useStartWorkSessionMutation,
    usePauseWorkSessionMutation,
    useResumeWorkSessionMutation,
    useFinishWorkSessionMutation,
    useCancelWorkSessionMutation,
    useGetSanitizedOrdersQuery,
    useResolveDroppedImagesMutation,
} from '@/redux/features/production/productionApi';

import { getBanglaWorkflowError } from '@/lib/order-production-errors';
const orderOf = (session: IProductionWorkSession) =>
    typeof session.orderId === 'object' ? session.orderId : null;
type WorkDialog = {
    stage: 'confirm' | 'details';
    type: 'release' | 'submit';
    origin: 'release' | 'submit';
    session: IProductionWorkSession;
};
function WorkClock({ session }: { session: IProductionWorkSession }) {
    const [now, setNow] = useState(() => Date.now());
    useEffect(() => {
        const timer = setInterval(() => setNow(Date.now()), 1000);
        return () => clearInterval(timer);
    }, []);
    const end =
        session.status === 'paused' && session.pausedAt
            ? new Date(session.pausedAt).getTime()
            : now;
    const seconds = Math.max(
        0,
        Math.floor((end - new Date(session.startTime).getTime()) / 1000) -
            (session.totalPausedSeconds || 0),
    );
    return (
        <span className="font-mono text-3xl font-semibold tabular-nums">
            {[
                Math.floor(seconds / 3600),
                Math.floor(seconds / 60) % 60,
                seconds % 60,
            ]
                .map((n) => String(n).padStart(2, '0'))
                .join(':')}
        </span>
    );
}

export function ProductionWorkstation() {
    const { socket } = useSocket();
    const access = useProductionAccess();
    const activeQuery = useGetActiveSessionQuery(undefined, {
        pollingInterval: 15000,
    });
    const heldQuery = useGetHeldWorkSessionsQuery(undefined, {
        pollingInterval: 15000,
    });
    const active = activeQuery.data?.data;
    const activeSessions = activeQuery.data?.activeSessions ?? (active?.status === 'active' ? [active] : []);
    const activeOrderIds = new Set(activeSessions.map((session) => orderOf(session)?._id));
    const held = heldQuery.data?.data || [];
    const [order, setOrder] = useState<ISanitizedProductionOrder | null>(null);
    const [confirmStart, setConfirmStart] = useState(false);
    const [resolveDropped, resolveState] = useResolveDroppedImagesMutation();
    const ordersQuery = useGetSanitizedOrdersQuery({ includeCompleted: false });
    const [status, setStatus] = useState('all');
    const [requestedNames, setRequestedNames] = useState<string[]>([]);
    const [matchingOrders, setMatchingOrders] = useState<{ orderId: string; orderName: string; clientId: string }[]>([]);
    const [matchingNames, setMatchingNames] = useState<string[]>([]);
    const [pendingManualNames, setPendingManualNames] = useState<string[]>([]);
    const [search, setSearch] = useState('');
    const [visibleCount, setVisibleCount] = useState(100);
    const [stagedSearch, setStagedSearch] = useState('');
    const [history, setHistory] = useState<string | null>(null);
    const [dialog, setDialog] = useState<WorkDialog | null>(null);
    const [steps, setSteps] = useState<string[]>([]);
    const [qcCompleted, setQcCompleted] = useState(false);
    const [note, setNote] = useState('');
    const [releaseAll, setReleaseAll] = useState(true);
    const [releaseNames, setReleaseNames] = useState<string[]>([]);
    const [releaseError, setReleaseError] = useState('');
    const [inlineError, setInlineError] = useState('');
    const [inlineWarning, setInlineWarning] = useState('');
    const [start, startState] = useStartWorkSessionMutation();
    const [pause, pauseState] = usePauseWorkSessionMutation();
    const [resume, resumeState] = useResumeWorkSessionMutation();
    const [finish, finishState] = useFinishWorkSessionMutation();
    const [release, releaseState] = useCancelWorkSessionMutation();
    const busy = [
        startState,
        pauseState,
        resumeState,
        finishState,
        releaseState,
    ].some((s) => s.isLoading);
    const selectedId = order?._id;
    const selectedOrderActive = !!selectedId && activeOrderIds.has(selectedId);
    const imagesQuery = useGetOrderImagesQuery(
        { orderId: selectedId || '' },
        { skip: !selectedId, pollingInterval: 15000 },
    );
    const images = imagesQuery.currentData?.data?.images || [];
    const summary = imagesQuery.currentData?.data?.summary;
    const submitOrderId = dialog?.type === 'submit' ? orderOf(dialog.session)?._id : undefined;
    const submitImagesQuery = useGetOrderImagesQuery(
        { orderId: submitOrderId || '' },
        { skip: !submitOrderId, refetchOnMountOrArgChange: true },
    );
    const submitImages = submitImagesQuery.currentData?.data?.images;
    const workSteps = dialog?.type === 'submit'
        ? resolveOrderSteps(orderOf(dialog.session)?.requiredSteps)
        : [];
    const workProgress = dialog?.type === 'submit' && submitImages && !submitImagesQuery.isFetching && !submitImagesQuery.isError
        ? getWorkBatchProgress(dialog.session.imageNames, submitImages, workSteps, steps)
        : null;
    const blockedStems = new Set(images.filter(isProductionImageBlocked).map((image) => productionImageStem(image.imageName)));
    const available = images.filter((image) => !blockedStems.has(productionImageStem(image.imageName)));
    const visibleAvailable = available.filter((image) => image.imageName.toLowerCase().includes(search.trim().toLowerCase()));
    const registryLocked = imagesQuery.currentData?.data.order.imageRegistryLocked;
    const heldNames = new Set(held
        .filter((session) => orderOf(session)?._id === selectedId)
        .flatMap((session) => session.imageNames));
    const { ready, skipped } = classifyProductionSelection(summary ? requestedNames : [], images, heldNames, registryLocked);
    const staged = ready.map((entry) => entry.name);
    const newCount = ready.filter((entry) => !entry.registered).length;
    const capacity = Math.max(0, (order?.imageQuantity || 0) - (summary?.totalRegistered || 0));
    const blocked = newCount > capacity;
    const requestByName = new Map(ready.map((entry) => [entry.name, entry.requestedName]));
    const skippedCounts = new Map<string, number>();
    for (const { reason } of skipped) {
        const label = unavailableImageReasons[reason];
        skippedCounts.set(label, (skippedCounts.get(label) ?? 0) + 1);
    }
    const unfinishedSteps = workProgress && dialog
        ? workSteps.filter((step) => workProgress.completedCount[step.name] !== dialog.session.imageCount)
        : [];
    const allStepsSelected = unfinishedSteps.length > 0 && unfinishedSteps.every((step) => steps.includes(step.name));
    const unselectImage = (name: string) =>
        setRequestedNames((previous) => previous.filter((requested) => requested !== requestByName.get(name)));
    const { refetch: refetchActive } = activeQuery;
    const { refetch: refetchHeld } = heldQuery;
    const { refetch: refetchImages } = imagesQuery;
    const { refetch: refetchSubmitImages } = submitImagesQuery;
    useEffect(() => {
        if (!socket) return;
        const update = () => {
            refetchActive();
            refetchHeld();
            if (selectedId) refetchImages();
            if (submitOrderId && submitOrderId !== selectedId) refetchSubmitImages();
        };
        const events = [
            'production:images_updated',
            'production:images_locked',
            'production:session_started',
            'production:session_finished',
            'production:session_cancelled',
            'production:session_paused',
            'production:session_resumed',
            'production:session_reassigned',
        ];
        events.forEach((e) => socket.on(e, update));
        return () => {
            events.forEach((e) => socket.off(e, update));
        };
    }, [
        socket,
        selectedId,
        submitOrderId,
        refetchActive,
        refetchHeld,
        refetchImages,
        refetchSubmitImages,
    ]);
    const addNames = (names: string[]) => {
        setRequestedNames((previous) => [...new Set([...previous, ...names])]);
    };
    const identifyFiles = async (names: string[]) => {
        setMatchingOrders([]);
        setMatchingNames([]);
        setInlineError('');
        setInlineWarning('');
        try {
            const result = await resolveDropped({ imageNames: names }).unwrap();
            const found = ordersQuery.data?.data.find((item) => item._id === result.data.orderId);
            if (!found) { toast.error('মিলে যাওয়া অর্ডারটি এখন পাওয়া যাচ্ছে না। অর্ডারের তালিকা রিফ্রেশ করুন।'); return; }
            changeOrder(found);
            setRequestedNames(result.data.imageNames);
        } catch (error) {
            const data = (error as { data?: { unmatched?: string[]; candidates?: { orderId: string; orderName: string; clientId: string }[] } })?.data;
            if (data?.candidates?.length) { setMatchingOrders(data.candidates); setMatchingNames(names); }
            else {
                if (data?.unmatched?.length) {
                    setPendingManualNames(names);
                    setInlineWarning(`${data.unmatched.length.toLocaleString('bn-BD')}টি ফাইলের জন্য অর্ডার মেলেনি। অর্ডার বেছে নিলে কোন ফাইলগুলো নেওয়া যাবে তা দেখা যাবে।`);
                } else {
                    const message = getBanglaWorkflowError(error, 'ফাইলের নাম থেকে অর্ডার খুঁজে পাওয়া যায়নি। নামগুলো যাচাই করে আবার চেষ্টা করুন।');
                    setInlineError(message);
                    toast.error(message);
                }
            }
        }
    };
    const dropzone = useDropzone({
        noClick: true,
        noKeyboard: true,
        disabled: busy || resolveState.isLoading,
        onDrop: (files) => {
            const images = files.filter(isImageFile);
            if (images.length !== files.length) toast.warning(`ছবি নয় এমন ${(files.length - images.length).toLocaleString("bn-BD")}টি ফাইল বাদ দেওয়া হয়েছে।`);
            if (images.length) {
                const names = images.map((file) => file.name);
                void (order ? addNames(names) : identifyFiles(names));
            }
            else if (!files.length) setInlineError('অর্ডার শনাক্ত করতে ছবির ফাইল বেছে নিন।');
        },
    });
    const releaseDropzone = useDropzone({
        noClick: true,
        noKeyboard: true,
        disabled: dialog?.stage !== 'details' || dialog.type !== 'release' || releaseAll || busy,
        onDrop: (files) => {
            if (!dialog) return;
            const names = dialog.session.imageNames;
            const selected: string[] = [];
            const invalid: string[] = [];
            for (const file of files) {
                const name = file.name.trim();
                const matches = names.includes(name) ? [name] : names.filter(
                    (candidate) => productionImageStem(candidate) === productionImageStem(name),
                );
                if (matches.length === 1) selected.push(matches[0]);
                else invalid.push(name);
            }
            setReleaseNames((previous) => [...new Set([...previous, ...selected])]);
            setReleaseError(invalid.length ? `${invalid.length.toLocaleString("bn-BD")}টি নাম এই ব্যাচের নির্দিষ্ট কোনো ছবির সঙ্গে হুবহু মেলেনি। নাম দেখে আবার চেষ্টা করুন।` : '');
        },
    });
    const changeOrder = (next: ISanitizedProductionOrder | null) => {
        setOrder(next);
        setRequestedNames(pendingManualNames);
        setPendingManualNames([]);

        setSearch('');
        setVisibleCount(100);
        setStagedSearch('');
        setInlineError('');
        setInlineWarning('');
    };
    const run = async (operation: () => Promise<unknown>, success: string) => {
        setInlineError('');
        try {
            await operation();
            toast.success(success);
            return true;
        } catch (error) {
            const message = getBanglaWorkflowError(error, 'কাজের পরিবর্তন সেভ করা যায়নি। পেজ রিফ্রেশ করে আবার চেষ্টা করুন। সমস্যা থাকলে টিম লিডারকে জানান।');
            setInlineError(message);
            toast.error(message);
            return false;
        }
    };
    const openDialog = (
        type: 'release' | 'submit',
        session: IProductionWorkSession,
    ) => {
        setDialog({ stage: 'confirm', type, origin: type, session });
        setSteps([]);
        setQcCompleted(false);
        setNote('');
        setInlineError('');
        setReleaseAll(true);
        setReleaseNames([]);
        setReleaseError('');
    };
    const chooseDialog = (all: boolean) => {
        if (!dialog || dialog.stage !== 'confirm') return;
        setReleaseAll(all);
        setReleaseNames([]);
        setReleaseError('');
        setSteps([]);
        setQcCompleted(false);
        setNote('');
        setInlineError('');
        setDialog({ ...dialog, stage: 'details', type: all ? dialog.type : 'release' });
    };
    const submitDialog = async () => {
        if (!dialog || dialog.stage !== 'details') return;
        const reviewReady = !!workProgress?.readyForReview;
        const bypassReview = qcCompleted && reviewReady;
        const ok = await run(
            () =>
                dialog.type === 'release'
                    ? release({
                          sessionId: dialog.session._id,
                          reason: note || undefined,
                          imageNames: releaseAll ? undefined : releaseNames,
                      }).unwrap()
                    : finish({
                          sessionId: dialog.session._id,
                          completedSteps: steps,
                          qcCompleted: bypassReview,
                          notes: note || undefined,
                      }).unwrap(),
            dialog.type === 'release'
                ? releaseAll
                    ? 'সব ছবি ছেড়ে দেওয়া হয়েছে। অন্য এডিটররা এখন সেগুলো নিতে পারবেন।'
                    : `${releaseNames.length.toLocaleString("bn-BD")}টি ছবি ছেড়ে দেওয়া হয়েছে। ${(dialog.session.imageCount - releaseNames.length).toLocaleString("bn-BD")}টি আপনার কাছে আছে।`
                : bypassReview ? 'কাজ ও কোয়ালিটি চেক সম্পন্ন হয়েছে।'
                    : reviewReady ? 'কাজ কোয়ালিটি চেকের জন্য জমা হয়েছে।'
                    : 'শেষ করা ধাপ সেভ হয়েছে। বাকি কাজ নেওয়া যাবে।',
        );
        if (ok) setDialog(null);
    };
    if (!access.isLoading && !access.staff)
        return (
            <Card>
                <CardHeader>
                    <CardTitle>Your supervisor workspace is ready</CardTitle>
                    <CardDescription>
                        Use Orders & quality check to review work, or Team
                        activity to hand over and release images. Taking images
                        yourself requires a linked staff profile.
                    </CardDescription>
                </CardHeader>
            </Card>
        );
    if (activeQuery.isLoading) return <Skeleton className="h-72 w-full" />;
    if (activeQuery.isError)
        return (
            <Alert variant="destructive" lang="bn">
                <AlertTitle>আপনার চলমান কাজ লোড করা যায়নি</AlertTitle>
                <AlertDescription>
                    আপনার ইন্টারনেট সংযোগ দেখে আবার চেষ্টা করুন।
                    <Button
                        className="mt-3"
                        variant="outline"
                        onClick={() => activeQuery.refetch()}
                    >
                        আবার চেষ্টা করুন
                    </Button>
                </AlertDescription>
            </Alert>
        );
    return (
        <div className="space-y-6">
            {inlineError && !dialog && (
                <Alert variant="destructive" lang="bn">
                    <AlertTitle>কাজটি সম্পন্ন হয়নি</AlertTitle>
                    <AlertDescription>{inlineError}</AlertDescription>
                </Alert>
            )}
            {inlineWarning && !dialog && (
                <Alert lang="bn" className="border-status-warning-foreground/30 bg-status-warning text-status-warning-foreground">
                    <AlertTitle>তালিকা থেকে অর্ডার বেছে নিন</AlertTitle>
                    <AlertDescription className="text-status-warning-foreground">{inlineWarning}</AlertDescription>
                </Alert>
            )}
            {activeSessions.length > 0 && (
                <div className="flex flex-wrap items-center justify-between gap-3">
                    <h3 className="font-semibold">Active batches ({activeSessions.length})</h3>
                    <Button asChild variant="outline">
                        <a href="#take-production-images">Take more images</a>
                    </Button>
                </div>
            )}
            {activeSessions.map((running) => (
                <Card key={running._id} className="border-primary/30">
                    <CardHeader>
                        <div className="flex flex-wrap items-center justify-between gap-4">
                            <div>
                                <Badge className="mb-3">Working now</Badge>
                                <CardTitle className="text-xl">
                                    {orderOf(running)?.orderName ?? 'Removed order'}
                                </CardTitle>
                                <CardDescription className="mt-1">
                                    {running.imageCount} images are reserved for
                                    you.
                                </CardDescription>
                            </div>
                            <WorkClock session={running} />
                        </div>
                    </CardHeader>
                    <CardContent className="space-y-5">
                        {orderOf(running)?.instruction && (
                            <div className="rounded-lg bg-muted p-4 text-sm whitespace-pre-wrap">
                                <strong className="block mb-1">
                                    Order instructions
                                </strong>
                                {orderOf(running)?.instruction}
                            </div>
                        )}
                        <div className="grid gap-3 md:grid-cols-3">
                            <div className="rounded-lg border p-4">
                                <Button
                                    className="w-full"
                                    disabled={busy || !orderOf(running)?._id}
                                    onClick={() =>
                                        openDialog('submit', running)
                                    }
                                >
                                    <CheckCircle2 className="size-4" /> Submit
                                    work
                                </Button>
                                <p className="mt-2 text-sm text-muted-foreground">
                                    Choose the steps you completed.
                                </p>
                            </div>
                            <div className="rounded-lg border p-4">
                                <Button
                                    variant="outline"
                                    className="w-full"
                                    disabled={busy}
                                    onClick={() =>
                                        run(
                                            () =>
                                                pause({
                                                    sessionId: running._id,
                                                }).unwrap(),
                                            'টাইমার বিরতিতে আছে। ছবিগুলো আপনার কাছেই আছে।',
                                        )
                                    }
                                >
                                    <Pause className="size-4" /> Hold for me
                                </Button>
                                <p className="mt-2 text-sm text-muted-foreground">
                                    Pause the timer. Keep your images.
                                </p>
                            </div>
                            <div className="rounded-lg border p-4">
                                <Button
                                    variant="outline"
                                    className="w-full"
                                    disabled={busy}
                                    onClick={() =>
                                        openDialog('release', running)
                                    }
                                >
                                    <ArrowRight className="size-4" /> Release
                                    for others
                                </Button>
                                <p className="mt-2 text-sm text-muted-foreground">
                                    Stop working. Let someone else take over.
                                </p>
                            </div>
                        </div>
                        <div className="flex flex-wrap gap-3">
                            <details className="flex-1 text-sm">
                                <summary className="cursor-pointer">
                                    View my {running.imageCount} image names
                                </summary>
                                <ScrollBox maxHeight="10rem" className="mt-3">
                                    <p className="break-all text-muted-foreground">
                                        {running.imageNames.join(', ')}
                                    </p>
                                </ScrollBox>
                            </details>
                            <Button
                                variant="ghost"
                                size="sm"
                                disabled={!orderOf(running)?._id}
                                onClick={() => setHistory(orderOf(running)?._id || null)}
                            >
                                <History className="size-4" /> Order history
                            </Button>
                        </div>
                    </CardContent>
                </Card>
            ))}
            <Card id="take-production-images" className="scroll-mt-24">
                <CardHeader>
                    <CardTitle>What will you work on?</CardTitle>
                    <CardDescription>
                        Find the client or order, then take available
                        images or add filenames.
                    </CardDescription>
                </CardHeader>
                <CardContent className="space-y-5">
                    <OrderPicker
                        value={order}
                        onChange={changeOrder}
                        status={status}
                        onStatusChange={(next) => {
                            setStatus(next);
                            changeOrder(null);
                        }}
                        disabled={busy || resolveState.isLoading}
                    />
                    {selectedOrderActive && (
                        <p role="status" className="text-sm text-muted-foreground">
                            You already have an active batch on this order. Choose another order or manage the active batch above.
                        </p>
                    )}
                    {!!matchingOrders.length && <div role="alert" lang="bn" className="space-y-2 rounded-lg border p-3">
                        <p className="text-sm font-medium">এই ফাইলের নামগুলো একাধিক অর্ডারে আছে। সঠিক অর্ডারটি বেছে নিন।</p>
                        {matchingOrders.map((candidate) => <Button key={candidate.orderId} type="button" variant="outline" className="mr-2" onClick={() => {
                            const found = ordersQuery.data?.data.find((item) => item._id === candidate.orderId);
                            if (!found) { toast.error('এই অর্ডারে এখন কাজ নেওয়া যাচ্ছে না।'); return; }
                            changeOrder(found);
                            setRequestedNames(matchingNames);
                            setMatchingOrders([]);
                            setMatchingNames([]);
                        }}>{candidate.orderName} · {candidate.clientId}</Button>)}
                    </div>}
                    {order && (
                        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-muted/50 p-4">
                            <div className="space-y-1">
                                <p className="font-medium">
                                    {order.clientId?.clientId} ·{' '}
                                    {order.orderName}
                                </p>
                                <p className="text-sm text-muted-foreground">
                                    {order.imageQuantity} ordered ·{' '}
                                    {summary?.totalRegistered ?? '…'}{' '}
                                    registered · {available.length}{' '}
                                    available to take
                                </p>
                            </div>
                            <Button
                                variant="outline"
                                size="sm"
                                onClick={() => setHistory(order._id)}
                            >
                                <History className="size-4" /> History
                            </Button>
                        </div>
                    )}
                    {order?.instruction && (
                        <p className="text-sm whitespace-pre-wrap">
                            <strong>Instructions: </strong>
                            {order.instruction}
                        </p>
                    )}
                </CardContent>
            </Card>
            <section lang="bn" aria-label="কাজের জন্য ছবি যোগ করুন">
                <div {...dropzone.getRootProps({ className: cn(
                    'flex flex-col items-center gap-2 rounded-xl border-2 border-dashed border-input bg-muted/40 p-5 text-center transition-colors',
                    dropzone.isDragActive && 'border-primary bg-primary/10',
                ) })}>
                    <input {...dropzone.getInputProps({ 'aria-label': 'ছবির ফাইল বেছে নিন', accept: 'image/*,.psd,.psb,.ai,.eps,.dng,.cr2,.nef,.arw,.heic,.heif' })} />
                    <span className="rounded-lg bg-primary/10 p-2 text-primary">
                        <UploadCloud aria-hidden="true" className="size-5" />
                    </span>
                    <p className="font-medium">{dropzone.isDragActive ? 'ছবি যোগ করতে এখানে ছেড়ে দিন' : 'ছবির ফাইল এখানে টেনে আনুন'}</p>
                    <Button type="button" variant="outline" disabled={busy || resolveState.isLoading} onClick={dropzone.open}>
                        {resolveState.isLoading ? 'অর্ডার খোঁজা হচ্ছে…' : 'ছবির ফাইল বেছে নিন'}
                    </Button>
                    <p className="text-sm leading-relaxed text-muted-foreground">
                        {order
                            ? 'যেসব ছবি নেওয়া যাবে, সেগুলো আপনার নির্বাচনে যোগ হবে।'
                            : 'ফাইলের নাম দিয়ে অর্ডার খোঁজা হবে। চাইলে আগে তালিকা থেকে অর্ডার বেছে নিন।'}
                        {' '}শুধু ফাইলের নাম মিলিয়ে দেখা হয়।
                    </p>
                </div>
            </section>
            {order && (
                <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,360px)]">
                    <Card>
                        <CardHeader>
                            <CardTitle className="text-base">
                                Choose images
                            </CardTitle>
                            <CardDescription>
                                Released and unfinished images can be
                                taken again without using extra order
                                slots.
                            </CardDescription>
                        </CardHeader>
                        <CardContent className="space-y-4">
                            {imagesQuery.isError ? (
                                <Button
                                    variant="outline"
                                    onClick={() =>
                                        imagesQuery.refetch()
                                    }
                                >
                                    এই অর্ডারের ছবিগুলো লোড করা যায়নি। আবার চেষ্টা করুন।
                                </Button>
                            ) : imagesQuery.isLoading ? (
                                <Skeleton className="h-40" />
                            ) : (
                                <>
                                    <div className="flex flex-wrap items-center gap-2 sm:flex-nowrap">
                                        <Input
                                            aria-label="Search available images"
                                            placeholder="Search available image names…"
                                            value={search}
                                            onChange={(e) =>
                                                setSearch(
                                                    e.target.value,
                                                )
                                            }
                                        />
                                        <Button
                                            variant="outline"
                                            disabled={
                                                !visibleAvailable.length ||
                                                busy
                                            }
                                            onClick={() =>
                                                addNames(
                                                    visibleAvailable.map(
                                                        (i) =>
                                                            i.imageName,
                                                    ),
                                                )
                                            }
                                        >
                                            {search.trim() ? 'মিলে যাওয়া সব ছবি বেছে নিন' : 'নেওয়া যাবে এমন সব ছবি বেছে নিন'}
                                        </Button>
                                    </div>
                                    <ScrollBox maxHeight="16rem" className="rounded-lg border">
                                        {visibleAvailable.length ? (
                                            visibleAvailable
                                                .slice(0, visibleCount)
                                                .map((image) => (
                                                    <label
                                                        key={image._id}
                                                        className="flex cursor-pointer items-center gap-3 border-b last:border-0 px-4 py-3 hover:bg-muted/40"
                                                    >
                                                        <Checkbox
                                                            checked={staged.includes(
                                                                image.imageName,
                                                            )}
                                                            disabled={
                                                                busy
                                                            }
                                                            onCheckedChange={(
                                                                checked,
                                                            ) =>
                                                                checked
                                                                    ? addNames(
                                                                          [
                                                                              image.imageName,
                                                                          ],
                                                                      )
                                                                    : unselectImage(image.imageName)
                                                            }
                                                        />
                                                        <span className="min-w-0 flex-1">
                                                            <span className="block truncate text-sm font-medium">
                                                                {
                                                                    image.imageName
                                                                }
                                                            </span>
                                                            <span className="text-xs text-muted-foreground">
                                                                {image.isRevision
                                                                    ? 'Revision requested'
                                                                    : image
                                                                            .completedSteps
                                                                            .length
                                                                      ? `${image.completedSteps.length} steps already done`
                                                                      : 'Ready to take'}
                                                            </span>
                                                        </span>
                                                        <Badge variant="secondary">
                                                            Available
                                                        </Badge>
                                                    </label>
                                                ))
                                        ) : (
                                            <p className="p-6 text-sm text-muted-foreground">
                                                {search
                                                    ? 'এই নামে নেওয়ার মতো ছবি পাওয়া যায়নি।'
                                                    : registryLocked ? 'এই অর্ডারে এখন নেওয়ার মতো ছবি নেই।' : 'নেওয়ার মতো নিবন্ধিত ছবি নেই। নতুন কাজ শুরু করতে উপরের বোতাম দিয়ে ফাইল বেছে নিন।'}
                                            </p>
                                        )}
                                    </ScrollBox>
                                    {visibleAvailable.length >
                                        visibleCount && (
                                        <Button
                                            variant="ghost"
                                            onClick={() =>
                                                setVisibleCount(
                                                    (n) => n + 100,
                                                )
                                            }
                                        >
                                            Show more images (
                                            {visibleAvailable.length -
                                                visibleCount}{' '}
                                            remaining)
                                        </Button>
                                    )}
                                    <p className="flex items-center gap-2 text-xs text-muted-foreground">
                                        <LockKeyhole className="size-3" />{' '}
                                        অন্য এডিটরের কাছে থাকা ছবি নেওয়া যাবে না।
                                    </p>
                                </>
                            )}
                        </CardContent>
                    </Card>
                    <Card className="h-fit lg:sticky lg:top-4">
                        <CardHeader>
                            <CardTitle className="text-base">
                                কাজের জন্য বাছাই{' '}
                                <Badge
                                    variant="secondary"
                                    className="ml-2"
                                >
                                    {staged.length}
                                </Badge>
                            </CardTitle>
                            <CardDescription>
                                {newCount.toLocaleString('bn-BD')}টি নতুন · {(staged.length - newCount).toLocaleString('bn-BD')}টি নিবন্ধিত
                            </CardDescription>
                        </CardHeader>
                        <CardContent className="space-y-4">
                            {staged.length > 100 && (
                                <>
                                    <Input
                                        aria-label="Search selected filenames"
                                        placeholder="Find a selected filename…"
                                        value={stagedSearch}
                                        onChange={(e) =>
                                            setStagedSearch(
                                                e.target.value,
                                            )
                                        }
                                    />
                                    <p className="text-xs text-muted-foreground">
                                        Showing up to 100 names. All{' '}
                                        {staged.length} selected images
                                        will be taken.
                                    </p>
                                </>
                            )}
                            <ScrollBox maxHeight="16rem" className="rounded-md"><div className="space-y-1">
                                {staged.length ? (
                                    staged
                                        .filter((name) =>
                                            name
                                                .toLowerCase()
                                                .includes(
                                                    stagedSearch.toLowerCase(),
                                                ),
                                        )
                                        .slice(0, 100)
                                        .map((name) => (
                                            <div
                                                key={name}
                                                className="flex items-center gap-2 rounded-md bg-muted/50 px-2 py-1"
                                            >
                                                <FileImage className="size-3 shrink-0" />
                                                <span
                                                    className="truncate flex-1 text-xs"
                                                    title={name}
                                                >
                                                    {name}
                                                </span>
                                                <Button
                                                    variant="ghost"
                                                    size="icon"
                                                    className="size-7"
                                                    aria-label={`Remove ${name}`}
                                                    disabled={busy}
                                                    onClick={() => unselectImage(name)}
                                                >
                                                    <X className="size-3" />
                                                </Button>
                                            </div>
                                        ))
                                ) : (
                                    <p className="py-4 text-sm text-muted-foreground">
                                        কাজ শুরু করতে তালিকা থেকে ছবি বেছে নিন বা ফাইল যোগ করুন।
                                    </p>
                                )}
                            </div></ScrollBox>
                            {newCount > capacity && (
                                <p
                                    role="alert" lang="bn"
                                    className="text-sm text-destructive"
                                >
                                    এই অর্ডারে আরও {capacity.toLocaleString("bn-BD")}টি নতুন ছবি যোগ করা যাবে।
                                    মোট {order.imageQuantity.toLocaleString("bn-BD")}টির মধ্যে {(summary?.totalRegistered ?? 0).toLocaleString("bn-BD")}টি নিবন্ধিত।
                                    {(newCount - capacity).toLocaleString("bn-BD")}টি নতুন ফাইল বাদ দিন বা টিম লিডারকে সীমা বাড়াতে বলুন।
                                </p>
                            )}
                            {skipped.length > 0 && (
                                <div lang="bn" className="space-y-2 rounded-lg border border-status-warning-foreground/25 bg-status-warning p-3 text-sm leading-relaxed text-status-warning-foreground">
                                    <p role="status" className="font-medium">
                                        {skipped.length.toLocaleString('bn-BD')}টি ফাইল বাদ গেছে। {staged.length.toLocaleString('bn-BD')}টি ছবি নেওয়ার জন্য প্রস্তুত।
                                    </p>
                                    <ul className="list-inside list-disc">
                                        {[...skippedCounts].map(([reason, count]) => (
                                            <li key={reason}>{count.toLocaleString('bn-BD')}টি · {reason}</li>
                                        ))}
                                    </ul>
                                    <details>
                                        <summary className="cursor-pointer rounded-sm font-medium focus-visible:ring-2 focus-visible:ring-ring">
                                            বাদ যাওয়া ফাইলের নাম দেখুন
                                        </summary>
                                        <ul className="mt-2 max-h-40 space-y-1 overflow-y-auto">
                                            {skipped.map(({ name, reason }) => (
                                                <li key={name} className="border-t border-current/15 pt-1">
                                                    <span className="block [overflow-wrap:anywhere]" lang="en">{name}</span>
                                                    <span className="text-xs">{unavailableImageReasons[reason]}</span>
                                                </li>
                                            ))}
                                        </ul>
                                    </details>
                                    {skipped.some(({ reason }) => reason === 'approved' || reason === 'pending') && (
                                        <p className="text-xs">আবার সম্পাদনা দরকার হলে টিম লিডার বা কোয়ালিটি চেক টিমকে ছবিটি সংশোধনের জন্য ফেরত পাঠাতে বলুন।</p>
                                    )}
                                    <Button type="button" variant="outline" size="sm" className="h-auto whitespace-normal text-left" disabled={busy} onClick={() => {
                                        const ignored = new Set(skipped.map(({ name }) => name));
                                        setRequestedNames((previous) => previous.filter((name) => !ignored.has(name)));
                                    }}>
                                        বাদ যাওয়া ফাইলগুলো তালিকা থেকে সরান
                                    </Button>
                                </div>
                            )}
                            <Button
                                className="w-full"
                                size="lg"
                                disabled={
                                    busy ||
                                    !staged.length ||
                                    blocked ||
                                    selectedOrderActive ||
                                    imagesQuery.isError ||
                                    !summary
                                }
                                onClick={() => setConfirmStart(true)}
                            >
                                <Play className="size-4" />
                                {startState.isLoading
                                    ? 'Taking images…'
                                    : `Take ${staged.length || ''} images & start`}
                            </Button>
                            <Dialog open={confirmStart} onOpenChange={setConfirmStart}>
                                <DialogContent>
                                    <DialogHeader><DialogTitle>Confirm this order</DialogTitle><DialogDescription>Check the matched order and client before starting work.</DialogDescription></DialogHeader>
                                    <p>Order Name: <strong>{order.orderName}</strong></p>
                                    <p>Client ID: <strong>{order.clientId?.clientId || 'Unknown'}</strong></p>
                                    <p>{staged.length} exact filenames selected</p>
                                    <DialogFooter>
                                        <Button variant="outline" onClick={() => setConfirmStart(false)}>Cancel</Button>
                                        <Button disabled={busy || blocked || !staged.length || selectedOrderActive || imagesQuery.isError || !summary || !order.clientId?.clientId} onClick={async () => {
                                    const ok = await run(
                                        () =>
                                            start({
                                                orderId: order._id,
                                                imageNames: staged,
                                            }).unwrap(),
                                        'ছবিগুলো আপনার কাছে বরাদ্দ হয়েছে। কাজের টাইমার শুরু হয়েছে।',
                                    );
                                    if (ok) {
                                        setRequestedNames([]);

                                        setConfirmStart(false);
                                    }
                                        }}>Yes, start work</Button>
                                    </DialogFooter>
                                </DialogContent>
                            </Dialog>
                            {!!requestedNames.length && (
                                <Button
                                    variant="ghost"
                                    className="w-full"
                                    disabled={busy}
                                    onClick={() => setRequestedNames([])}
                                >
                                    Clear selection
                                </Button>
                            )}
                            <p className="text-xs text-muted-foreground">
                                You can take any batch size within this
                                order’s {order.imageQuantity}-image
                                quantity.
                            </p>
                        </CardContent>
                    </Card>
                </div>
            )}
            {heldQuery.isError && (
                <Button variant="outline" onClick={() => heldQuery.refetch()}>
                    আপনার বিরতিতে রাখা কাজ লোড করা যায়নি। আবার চেষ্টা করুন।
                </Button>
            )}
            {!!held.length && (
                <section className="space-y-3">
                    <div>
                        <h3 className="font-semibold">
                            Held for you{' '}
                            <Badge variant="secondary">{held.length}</Badge>
                        </h3>
                        <p className="mt-1 text-sm text-muted-foreground">
                            These timers are paused. Resume them or release the
                            images for someone else.
                        </p>
                    </div>
                    <div className="grid gap-3 md:grid-cols-2">
                        {held.map((session) => (
                            <Card key={session._id}>
                                <CardContent className="pt-5 space-y-4">
                                    <div className="flex items-start justify-between gap-3">
                                        <div>
                                            <p className="font-medium">
                                                {orderOf(session)?.orderName}
                                            </p>
                                            <p className="text-sm text-muted-foreground">
                                                {session.imageCount} images ·
                                                Reserved for you
                                            </p>
                                        </div>
                                        <Badge variant="outline">On hold</Badge>
                                    </div>
                                    <div className="flex flex-wrap gap-2">
                                        <Button
                                            size="sm"
                                            disabled={busy || activeOrderIds.has(orderOf(session)?._id)}
                                            onClick={() =>
                                                run(
                                                    () =>
                                                        resume({
                                                            sessionId:
                                                                session._id,
                                                        }).unwrap(),
                                                    'কাজ আবার চালু হয়েছে। টাইমার চলছে।',
                                                )
                                            }
                                        >
                                            <Play className="size-3" />
                                            Resume
                                        </Button>
                                        <Button
                                            variant="outline"
                                            size="sm"
                                            disabled={busy}
                                            onClick={() =>
                                                openDialog('release', session)
                                            }
                                        >
                                            Release for others
                                        </Button>
                                        <Button
                                            variant="ghost"
                                            size="sm"
                                            onClick={() =>
                                                setHistory(
                                                    orderOf(session)?._id ||
                                                        null,
                                                )
                                            }
                                        >
                                            History
                                        </Button>
                                    </div>
                                    {activeOrderIds.has(orderOf(session)?._id) && (
                                        <p className="text-xs text-muted-foreground">
                                            Hold or submit the active batch on this order before resuming.
                                        </p>
                                    )}
                                </CardContent>
                            </Card>
                        ))}
                    </div>
                </section>
            )}
            <Dialog
                open={dialog?.stage === 'confirm'}
                onOpenChange={(open) => {
                    if (!open && dialog?.stage === 'confirm') setDialog(null);
                }}
            >
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>
                            {dialog?.type === 'release'
                                ? `Release all ${dialog.session.imageCount} images?`
                                : `Submit all ${dialog?.session.imageCount || 0} images?`}
                        </DialogTitle>
                        <DialogDescription>
                            <span className="mb-1 block font-medium text-foreground">
                                {dialog && (orderOf(dialog.session)?.orderName ?? 'Removed order')}
                            </span>
                            {dialog?.type === 'release'
                                ? 'You can release the whole batch or choose specific images. Saved steps stay recorded.'
                                : 'If some images are unfinished, release those images before submitting the rest.'}
                        </DialogDescription>
                    </DialogHeader>
                    <DialogFooter>
                        <Button variant="outline" onClick={() => chooseDialog(false)}>
                            {dialog?.type === 'release' ? 'No, choose images' : 'No, release some images'}
                        </Button>
                        <Button onClick={() => chooseDialog(true)}>
                            {dialog?.type === 'release' ? 'Yes, release all' : 'Yes, submit all'}
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
            <Dialog
                open={dialog?.stage === 'details'}
                onOpenChange={(open) => {
                    if (!open && dialog?.stage === 'details' && !busy) setDialog(null);
                }}
            >
                <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto">
                    <DialogHeader>
                        <DialogTitle>
                            {dialog?.type === 'release'
                                ? releaseAll ? 'Release all images' : 'Choose images to release'
                                : 'Which steps did you finish?'}
                        </DialogTitle>
                        <DialogDescription>
                            <span className="mb-1 block font-medium text-foreground">
                                {dialog && (orderOf(dialog.session)?.orderName ?? 'Removed order')}
                            </span>
                            {dialog?.type === 'release'
                                ? releaseAll
                                    ? `All ${dialog.session.imageCount} images will be available to other editors. Saved steps stay recorded.`
                                    : 'Drop or choose the files to release. The rest stay assigned to you.'
                                : `Select the steps completed on all ${dialog?.session.imageCount || 0} images in this batch.`}
                        </DialogDescription>
                    </DialogHeader>
                    {dialog?.type === 'release' && !releaseAll && (
                        <div className="space-y-3">
                            <div lang="bn" {...releaseDropzone.getRootProps({ className: cn(
                                'grid justify-items-center gap-2 rounded-lg border-2 border-dashed border-input p-4 text-center text-sm',
                                releaseDropzone.isDragActive && 'border-primary bg-primary/10',
                            ) })}>
                                <input {...releaseDropzone.getInputProps({ 'aria-label': 'ছেড়ে দেওয়ার ফাইল বেছে নিন' })} />
                                <UploadCloud aria-hidden="true" className="size-5 text-primary" />
                                <p>{releaseDropzone.isDragActive ? 'ফাইল যোগ করতে এখানে ছেড়ে দিন' : 'যেসব ছবি ছেড়ে দিতে চান, সেগুলোর ফাইল টেনে আনুন'}</p>
                                <Button type="button" variant="outline" size="sm" disabled={busy} onClick={releaseDropzone.open}>ফাইল বেছে নিন</Button>
                            </div>
                            <p className="text-xs text-muted-foreground">{releaseNames.length} of {dialog.session.imageCount} selected for release. The rest remain assigned to you.</p>
                            {!!releaseNames.length && <ScrollBox maxHeight="10rem" className="rounded-md border p-2"><div className="space-y-1">
                                {releaseNames.map((name) => <div key={name} className="flex items-center gap-2 text-xs">
                                    <span className="min-w-0 flex-1 truncate" title={name}>{name}</span>
                                    <Button variant="ghost" size="icon" className="size-6" aria-label={`Keep ${name}`} onClick={() => setReleaseNames((previous) => previous.filter((item) => item !== name))}><X className="size-3" /></Button>
                                </div>)}
                            </div></ScrollBox>}
                            {releaseError && <p role="alert" lang="bn" className="text-sm text-destructive">{releaseError}</p>}
                        </div>
                    )}
                    {dialog?.type === 'submit' && (
                        <div className="space-y-3">
                            {!workProgress && <div role="status" className="text-sm text-muted-foreground">
                                {submitImagesQuery.isError ? <>
                                    ছবির সংরক্ষিত অগ্রগতি লোড করা যায়নি।{' '}
                                    <Button type="button" size="sm" variant="outline" onClick={() => { void submitImagesQuery.refetch(); }}>আবার চেষ্টা করুন</Button>
                                </> : 'ছবির সেভ করা অগ্রগতি লোড হচ্ছে…'}
                            </div>}
                            {unfinishedSteps.length > 0 && (
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                    <span lang="bn" className="text-sm text-muted-foreground">
                                        {steps.length.toLocaleString('bn-BD')}টি ধাপ নির্বাচিত
                                    </span>
                                    <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => {
                                        setSteps(allStepsSelected ? [] : unfinishedSteps.map((step) => step.name));
                                        if (allStepsSelected) setQcCompleted(false);
                                    }}>
                                        {allStepsSelected ? 'নির্বাচন সরান' : 'সব ধাপ বেছে নিন'}
                                    </Button>
                                </div>
                            )}
                            {workSteps.map((step) => {
                                const doneCount = workProgress?.completedCount[step.name] || 0;
                                const alreadyDone = !!workProgress && doneCount === dialog.session.imageCount;
                                return (
                                <label
                                    key={step.name}
                                    className="flex cursor-pointer items-center gap-3 rounded-lg border p-3"
                                >
                                    <Checkbox
                                        checked={alreadyDone || steps.includes(step.name)}
                                        disabled={!workProgress || alreadyDone}
                                        onCheckedChange={(checked) => {
                                            setSteps((prev) =>
                                                checked
                                                    ? [...prev, step.name]
                                                    : prev.filter(
                                                          (n) =>
                                                              n !== step.name,
                                                      ),
                                            );
                                            if (!checked) setQcCompleted(false);
                                        }}
                                    />
                                    <span className="text-sm">{step.name}
                                        {alreadyDone && <span className="block text-xs text-muted-foreground">Already done on all {dialog.session.imageCount} images</span>}
                                        {!alreadyDone && doneCount > 0 && <span className="block text-xs text-muted-foreground">Already done on {doneCount} of {dialog.session.imageCount} images; select to finish the rest</span>}
                                    </span>
                                </label>
                            );})}
                            {workProgress && <p role="status" className="rounded-md border px-3 py-2 text-sm">
                                {workProgress.readyForReview
                                    ? qcCompleted ? 'সেভ করলে কাজ ও কোয়ালিটি চেক সম্পন্ন হবে।' : 'সেভ করলে ছবিগুলো কোয়ালিটি চেকের জন্য যাবে।'
                                    : 'সেভ করলে শেষ করা ধাপ জমা হবে। বাকি ধাপ শেষ হলে ছবি কোয়ালিটি চেকে যাবে।'}
                            </p>}
                            {[Role.ADMIN, Role.SUPER_ADMIN].includes(access.userRole as Role) && <label className="flex cursor-pointer items-center gap-3 rounded-lg border p-3">
                                <Checkbox checked={qcCompleted && !!workProgress?.readyForReview} disabled={!workProgress?.readyForReview} onCheckedChange={(checked) => setQcCompleted(checked === true)} />
                                <span className="text-sm">I completed Quality Check too — no separate review needed</span>
                            </label>}
                        </div>
                    )}
                    <div className="space-y-2">
                        <Label htmlFor="work-note">
                            {dialog?.type === 'release'
                                ? 'Handover note (optional)'
                                : 'Work note (optional)'}
                        </Label>
                        <Textarea
                            id="work-note"
                            maxLength={dialog?.type === 'release' ? 500 : 1000}
                            value={note}
                            onChange={(e) => setNote(e.target.value)}
                            placeholder="Anything the next person should know?"
                        />
                    </div>
                    {inlineError && (
                        <p role="alert" lang="bn" className="text-sm text-destructive">
                            {inlineError}
                        </p>
                    )}
                    <DialogFooter>
                        <Button
                            variant="outline"
                            disabled={busy}
                            onClick={() => {
                                if (dialog) setDialog({ ...dialog, stage: 'confirm', type: dialog.origin });
                            }}
                        >
                            Go back
                        </Button>
                        <Button
                            disabled={
                                busy ||
                                (dialog?.type === 'submit' && (!workProgress || !steps.length)) ||
                                (dialog?.type === 'release' && !releaseAll && !releaseNames.length)
                            }
                            onClick={submitDialog}
                        >
                            {busy
                                ? 'Saving…'
                                : dialog?.type === 'release'
                                  ? 'Release images'
                                  : 'Save completed steps'}
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
            <Dialog
                open={!!history}
                onOpenChange={(open) => {
                    if (!open) setHistory(null);
                }}
            >
                <DialogContent className="flex max-h-[85vh] min-w-0 flex-col overflow-hidden sm:max-w-2xl">
                    <DialogHeader className="shrink-0">
                        <DialogTitle>Order activity</DialogTitle>
                        <DialogDescription>
                            The work trail for this order, in Bangladesh time.
                        </DialogDescription>
                    </DialogHeader>
                    {history && (
                        <ScrollBox maxHeight="65vh" className="-mr-6 min-h-0 min-w-0 pr-6">
                            <ProductionActivity key={history} orderId={history} />
                        </ScrollBox>
                    )}
                </DialogContent>
            </Dialog>
        </div>
    );
}
