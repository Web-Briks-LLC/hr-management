type BatchImage = {
    imageName: string;
    requiredSteps?: string[];
    completedSteps?: { stepName: string }[];
};

type WorkStep = { name: string; code?: string };

export function getWorkBatchProgress(
    imageNames: string[],
    images: BatchImage[],
    requiredSteps: WorkStep[],
    selectedSteps: string[],
) {
    const byName = new Map(images.map((image) => [image.imageName, image]));
    const batch = imageNames.map((name) => byName.get(name));
    if (!batch.length || batch.some((image) => !image)) return null;

    const records = batch as BatchImage[];
    const completedCount = Object.fromEntries(requiredSteps.map((step) => [
        step.name,
        records.filter((image) => image.completedSteps?.some((done) => done.stepName === step.name)).length,
    ]));
    const readyForReview = records.every((image) => {
        const required = image.requiredSteps?.length
            ? image.requiredSteps.map((nameOrCode) => requiredSteps.find((step) => step.code === nameOrCode)?.name || nameOrCode)
            : requiredSteps.map((step) => step.name);
        const done = new Set([...(image.completedSteps || []).map((step) => step.stepName), ...selectedSteps]);
        return required.every((name) => done.has(name));
    });

    return { completedCount, readyForReview };
}
