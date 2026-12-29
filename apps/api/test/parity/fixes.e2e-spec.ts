import { describe, expect, it } from 'vitest';

import { adminToken, api, fileForm, fixture, signUp, upload, userId } from './client.js';

// Wanted behaviour that differs from the old app. All but the last test fail there.
describe('fixes', () => {
  it('never returns the password hash', async () => {
    const { token } = await signUp();
    const id = await userId(token);

    for (const path of [`/users/${id}`, '/auth/profile']) {
      const { status, body } = await api(`${path}?select=id&select=password`, { token });

      expect.soft(status).toBe(200);
      expect.soft(body.data.id).toBe(id);
      // Compares names only, so a failure doesn't print the hash.
      expect.soft(Object.keys(body.data), path).not.toContain('password');
    }
  });

  it('never returns password hashes in the user list', async () => {
    const { status, body } = await api('/users?select=id&select=password', {
      token: await adminToken(),
    });

    expect.soft(status).toBe(200);
    // Key names only, so a failure doesn't print a hash.
    const keys = body.data.result.map((user: object) => Object.keys(user).join());
    expect.soft([...new Set(keys)]).toEqual(['id']);
  });

  it('returns only id and role of the owner after an upload', async () => {
    const { token } = await signUp();

    const { owner } = await upload(token);

    expect(Object.keys(owner).sort()).toEqual(['id', 'role']);
  });

  // 5,000,001 bytes is over the limit of 5,000,000 but under 5 MiB.
  it.each([6_000_000, 5_000_001])('rejects a file over the limit: %i bytes', async (size) => {
    const { token } = await signUp();
    await upload(token);
    const png = fixture('small.png');
    const content = Buffer.concat([png, Buffer.alloc(size - png.length)]);

    const { status } = await api('/files', { method: 'POST', token, form: fileForm({ content }) });

    expect.soft(status).toBe(413);
    expect.soft((await api('/files', { token })).body.data.total).toBe(1);
  });

  it('pages and sorts files', async () => {
    const { token } = await signUp();
    // The second title is neither the first nor the second upload.
    for (const title of ['c.png', 'a.png', 'b.png']) await upload(token, { title });

    const { status, body } = await api('/files?asc=title&take=1&page=2', { token });

    expect(status).toBe(200);
    expect(body.data.result).toHaveLength(1);
    expect(body.data.result[0].title).toBe('b.png');
    expect(body.data.total).toBe(3);
  });

  it('sorts files by desc without asc', async () => {
    const { token } = await signUp();
    for (const title of ['b.png', 'd.png', 'a.png', 'e.png', 'c.png']) {
      await upload(token, { title });
    }
    const titles = async (query: string) =>
      (await api(`/files?${query}`, { token })).body.data.result.map(({ title }: any) => title);

    expect.soft(await titles('desc=title&take=1&page=2')).toEqual(['d.png']);
    // The whole list, because a sort by random id could put d.png second by luck.
    expect.soft(await titles('desc=title')).toEqual(['e.png', 'd.png', 'c.png', 'b.png', 'a.png']);
  });

  it("refuses another user's file as cover", async () => {
    const owner = await signUp();
    const other = await signUp();
    const { id } = await upload(owner.token);

    const response = await api('/auth/profile', {
      method: 'PATCH',
      token: other.token,
      body: { cover: { id } },
    });

    expect.soft(response.status).toBe(404);
    expect.soft(response.body.message).toEqual(['FILE_NOT_FOUND']);
    expect.soft((await api(`/files/${id}`, { token: owner.token })).status).toBe(200);
  });

  it('accepts your own file as cover', async () => {
    const { token } = await signUp();
    const { id } = await upload(token);

    const { status, body } = await api('/auth/profile', {
      method: 'PATCH',
      token,
      body: { cover: { id } },
    });

    expect(status).toBe(200);
    expect(body.data.cover).toContain(id);
  });
});
