import test from 'node:test';
import assert from 'node:assert/strict';
import { isImageFile } from './image-file.js';

test('folder metadata is excluded while order images remain selectable', () => {
    const names = ['PGB1400.jpg', 'PLBAK02.jpg', 'Thumbs.db'];
    const selected = names.filter((name) => isImageFile(new File([], name)));
    assert.deepEqual(selected, ['PGB1400.jpg', 'PLBAK02.jpg']);
    assert.equal(isImageFile(new File([], 'edited.psd')), true);
});
