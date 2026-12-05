import type { IOrderImage } from '@/types/production.type';

export const productionImageStem = (name: string) => name.replace(/\.[^.]+$/, '');

export const unavailableImageReasons = {
    approved: 'আগেই অনুমোদিত',
    pending: 'কোয়ালিটি চেকের অপেক্ষায়',
    held: 'আপনার বিরতিতে রাখা ব্যাচে আছে',
    locked: 'এডিটরের কাছে বরাদ্দ আছে',
    sibling: 'এই ছবির আরেকটি কপি বরাদ্দ বা জমা দেওয়া আছে',
    unregistered: 'এই অর্ডারে পুরো ফাইলের নামটি নিবন্ধিত নয়',
    ambiguous: 'একাধিক নিবন্ধিত নামের সঙ্গে মিলে গেছে',
    duplicate: 'একই ছবির আরেকটি ফাইল বাছাই করা হয়েছে',
} as const;

export function isProductionImageBlocked(image: IOrderImage) {
    return !!image.currentSessionId || !['unassigned', 'partially_completed', 'in_revision'].includes(image.status);
}

export function classifyProductionSelection(
    requested: string[], images: IOrderImage[], heldNames: ReadonlySet<string>, registryLocked = false,
) {
    const byName = new Map(images.map((image) => [image.imageName, image]));
    const byStem = new Map<string, IOrderImage[]>();
    for (const image of images) {
        const stem = productionImageStem(image.imageName);
        const siblings = byStem.get(stem) ?? [];
        siblings.push(image);
        byStem.set(stem, siblings);
    }
    const ready: { requestedName: string; name: string; registered: boolean }[] = [];
    const skipped: { name: string; reason: keyof typeof unavailableImageReasons }[] = [];
    const selectedStems = new Set<string>();
    for (const requestedName of new Set(requested)) {
        const stem = productionImageStem(requestedName);
        const siblings = byStem.get(stem) ?? [];
        const exact = byName.get(requestedName);
        const image = exact ?? (!registryLocked && siblings.length === 1 ? siblings[0] : undefined);
        let reason: keyof typeof unavailableImageReasons | undefined;
        if (!exact && registryLocked) reason = 'unregistered';
        else if (!exact && siblings.length > 1) reason = 'ambiguous';
        else if (image?.status === 'completed') reason = 'approved';
        else if (image?.status === 'pending_qc') reason = 'pending';
        else if (image && isProductionImageBlocked(image)) reason = heldNames.has(image.imageName) ? 'held' : 'locked';
        else if (siblings.some(isProductionImageBlocked)) reason = 'sibling';
        else if (selectedStems.has(stem)) reason = 'duplicate';

        if (reason) {
            skipped.push({ name: requestedName, reason });
        } else {
            selectedStems.add(stem);
            ready.push({ requestedName, name: image?.imageName ?? requestedName, registered: !!image });
        }
    }
    return { ready, skipped };
}
