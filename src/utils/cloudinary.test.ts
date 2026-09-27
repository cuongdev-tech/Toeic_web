import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { cloudinaryPublicIdFromUrl } from '../config/cloudinary';

describe('cloudinaryPublicIdFromUrl', () => {
  it('URL thường có version', () => {
    assert.equal(
      cloudinaryPublicIdFromUrl('https://res.cloudinary.com/demo/image/upload/v123/toeic/a/b.jpg'),
      'toeic/a/b',
    );
  });

  it('URL có transformation + version: public-id là đoạn sau /v<digits>/', () => {
    assert.equal(
      cloudinaryPublicIdFromUrl('https://res.cloudinary.com/demo/image/upload/w_300/v123/toeic/a/b.jpg'),
      'toeic/a/b',
    );
    assert.equal(
      cloudinaryPublicIdFromUrl('https://res.cloudinary.com/demo/video/upload/c_fill,w_100/v999/toeic/g/x.mp3'),
      'toeic/g/x',
    );
  });

  it('URL không version vẫn bóc transformation đầu', () => {
    assert.equal(
      cloudinaryPublicIdFromUrl('https://res.cloudinary.com/demo/image/upload/w_300/toeic/a.png'),
      'toeic/a',
    );
  });

  it('URL lạ trả null', () => {
    assert.equal(cloudinaryPublicIdFromUrl('https://example.com/x.jpg'), null);
  });
});
