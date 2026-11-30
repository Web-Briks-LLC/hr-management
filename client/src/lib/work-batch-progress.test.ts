import test from 'node:test';
import assert from 'node:assert/strict';
import { getWorkBatchProgress } from './work-batch-progress.js';

const required = ['step 1', 'step 2', 'step 3', 'step 4'].map((name) => ({ name }));
const image = (imageName: string, done: string[]) => ({
    imageName,
    completedSteps: done.map((stepName) => ({ stepName })),
});

test('previous steps remain done when a batch is taken again', () => {
    const names = ['a.jpg', 'b.jpg'];
    const images = names.map((name) => image(name, ['step 1', 'step 2']));
    const progress = getWorkBatchProgress(names, images, required, ['step 3', 'step 4']);
    assert.equal(progress?.completedCount['step 1'], 2);
    assert.equal(progress?.completedCount['step 2'], 2);
    assert.equal(progress?.readyForReview, true);
    assert.equal(getWorkBatchProgress(names, images, required, ['step 3'])?.readyForReview, false);
});

test('a step done on only some images is not shown as done for the whole batch', () => {
    const names = ['a.jpg', 'b.jpg'];
    const images = [image('a.jpg', ['step 1']), image('b.jpg', [])];
    assert.equal(getWorkBatchProgress(names, images, required, [])?.completedCount['step 1'], 1);
    assert.equal(getWorkBatchProgress(names, images.slice(0, 1), required, []), null);
});
