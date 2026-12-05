import assert from 'node:assert/strict';
import test from 'node:test';
import type { IOrderImage } from '@/types/production.type';
import { classifyProductionSelection } from './production-image-selection';

function image(imageName: string, status: IOrderImage['status'], currentSessionId: string | null = null): IOrderImage {
    return { imageName, status, currentSessionId } as IOrderImage;
}

test('a mixed drop keeps the two editable files and skips all twelve approved files', () => {
    const approved = Array.from({ length: 12 }, (_, index) => image(`approved-${index}.psd`, 'completed'));
    const available = [image('front.psd', 'in_revision'), image('back.psd', 'partially_completed')];
    const images = [...approved, ...available];
    const { ready, skipped } = classifyProductionSelection(images.map((item) => item.imageName), images, new Set(), true);

    assert.deepEqual(ready.map(({ name }) => name), ['front.psd', 'back.psd']);
    assert.equal(skipped.length, 12);
    assert.ok(skipped.every(({ reason }) => reason === 'approved'));
});

test('legacy aliases resolve once and are skipped if a registered sibling is locked', () => {
    const images = [image('front.jpg', 'unassigned'), image('rear.jpg', 'in_progress', 'session')];
    const { ready, skipped } = classifyProductionSelection(['front.psd', 'front.jpg', 'rear.psd', 'new.psd'], images, new Set(['rear.jpg']));

    assert.deepEqual(ready, [
        { requestedName: 'front.psd', name: 'front.jpg', registered: true },
        { requestedName: 'new.psd', name: 'new.psd', registered: false },
    ]);
    assert.deepEqual(skipped, [{ name: 'front.jpg', reason: 'duplicate' }, { name: 'rear.psd', reason: 'held' }]);
});

test('a locked image registry accepts only exact filenames', () => {
    const { ready, skipped } = classifyProductionSelection(['front.psd', 'new.psd', 'front.jpg'], [image('front.jpg', 'unassigned')], new Set(), true);

    assert.deepEqual(ready.map(({ name }) => name), ['front.jpg']);
    assert.deepEqual(skipped.map(({ reason }) => reason), ['unregistered', 'unregistered']);
});
