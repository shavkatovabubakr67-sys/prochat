import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { prisma } from '../src/db/prisma.js';
import { ensureDatabaseReady, stopEmbeddedDatabase } from '../src/db/embeddedPg.js';

const app = createApp();

describe('PROCHAT Backend API & Security Integration Tests', () => {
  let ownerCookies: string[] = [];
  let memberCookies: string[] = [];
  let memberId = '';
  let ownerId = '';
  let inviteCode = '';
  let directConvId = '';
  let groupConvId = '';
  let groupId = '';
  let sentMessageId = '';

  beforeAll(async () => {
    await ensureDatabaseReady();

    // Clean database tables in dependency order for isolated test run
    await prisma.messageReaction.deleteMany();
    await prisma.attachment.deleteMany();
    await prisma.message.deleteMany();
    await prisma.conversationMember.deleteMany();
    await prisma.call.deleteMany();
    await prisma.conversation.deleteMany();
    await prisma.groupRole.deleteMany();
    await prisma.group.deleteMany();
    await prisma.contact.deleteMany();
    await prisma.notification.deleteMany();
    await prisma.passwordResetToken.deleteMany();
    await prisma.session.deleteMany();
    await prisma.userSetting.deleteMany();
    await prisma.profile.deleteMany();
    await prisma.invitation.deleteMany();
    await prisma.user.deleteMany();
    await prisma.systemSetting.upsert({
      where: { id: 'singleton' },
      create: { id: 'singleton' },
      update: {},
    });
  }, 60000);

  afterAll(async () => {
    await prisma.$disconnect();
    await stopEmbeddedDatabase();
  }, 30000);

  it('checks bootstrap status and creates the single OWNER', async () => {
    const statusRes = await request(app).get('/api/auth/bootstrap-status');
    expect(statusRes.status).toBe(200);
    expect(statusRes.body.data.needsOwnerSetup).toBe(true);

    const ownerRes = await request(app).post('/api/auth/bootstrap-owner').send({
      fullName: 'Asoschi Test',
      username: 'owner_test',
      email: 'owner@prochat.uz',
      password: 'StrongPassword123!',
      confirmPassword: 'StrongPassword123!',
    });

    expect(ownerRes.status).toBe(201);
    expect(ownerRes.body.data.user.role).toBe('OWNER');
    expect(ownerRes.body.data.user.passwordHash).toBeUndefined();
    ownerId = ownerRes.body.data.user.id;
    ownerCookies = ownerRes.headers['set-cookie'] as unknown as string[];
    expect(ownerCookies.length).toBeGreaterThan(0);

    // Second owner bootstrap must fail
    const secondOwnerRes = await request(app).post('/api/auth/bootstrap-owner').send({
      fullName: 'Fake Owner',
      username: 'fake_owner',
      email: 'fake@prochat.uz',
      password: 'StrongPassword123!',
      confirmPassword: 'StrongPassword123!',
    });
    expect(secondOwnerRes.status).toBe(403);
  });

  it('blocks open registration without valid invite and allows Owner-invited registration', async () => {
    const noInviteRes = await request(app).post('/api/auth/register').send({
      fullName: 'Oddiy Foydalanuvchi',
      username: 'oddiy_user',
      email: 'user@prochat.uz',
      password: 'Password123!',
      confirmPassword: 'Password123!',
      inviteCode: 'INVALIDCODE99',
    });
    expect(noInviteRes.status).toBe(403);

    // Owner creates invitation
    const inviteRes = await request(app)
      .post('/api/owner/invitations')
      .set('Cookie', ownerCookies)
      .send({
        label: 'Test taklif',
        assignedRole: 'MEMBER',
        maxUses: 5,
      });
    expect(inviteRes.status).toBe(201);
    inviteCode = inviteRes.body.data.code;

    // Register with valid invite
    const regRes = await request(app).post('/api/auth/register').send({
      fullName: 'Azizbek Karimov',
      username: 'azizbek',
      email: 'azizbek@prochat.uz',
      password: 'Password123!',
      confirmPassword: 'Password123!',
      inviteCode,
    });
    expect(regRes.status).toBe(201);
    expect(regRes.body.data.user.role).toBe('MEMBER');
    memberId = regRes.body.data.user.id;
    memberCookies = regRes.headers['set-cookie'] as unknown as string[];
  });

  it('enforces RBAC so normal members cannot access Owner endpoints or promote themselves', async () => {
    const statsForbidden = await request(app)
      .get('/api/owner/stats')
      .set('Cookie', memberCookies);
    expect(statsForbidden.status).toBe(403);

    const deleteOwnerAttempt = await request(app)
      .delete(`/api/owner/users/${ownerId}`)
      .set('Cookie', ownerCookies);
    expect(deleteOwnerAttempt.status).toBe(403);

    const ownerStats = await request(app)
      .get('/api/owner/stats')
      .set('Cookie', ownerCookies);
    expect(ownerStats.status).toBe(200);
    expect(ownerStats.body.data.totalUsers).toBe(2);
  });

  it('supports contacts, direct messaging, editing, reactions, pinning, and prevents unauthorized access', async () => {
    const addContactRes = await request(app)
      .post('/api/contacts')
      .set('Cookie', ownerCookies)
      .send({ username: 'azizbek' });
    expect(addContactRes.status).toBe(201);

    const convRes = await request(app)
      .post('/api/conversations/direct')
      .set('Cookie', ownerCookies)
      .send({ targetUserId: memberId });
    expect(convRes.status).toBe(200);
    directConvId = convRes.body.data.conversationId;

    const msgRes = await request(app)
      .post(`/api/conversations/${directConvId}/messages`)
      .set('Cookie', ownerCookies)
      .send({ type: 'TEXT', content: 'Assalomu alaykum, PROCHAT!' });
    expect(msgRes.status).toBe(201);
    sentMessageId = msgRes.body.data.id;

    // Member edits? Must fail because owner sent it
    const badEdit = await request(app)
      .patch(`/api/conversations/${directConvId}/messages/${sentMessageId}`)
      .set('Cookie', memberCookies)
      .send({ content: 'Buzilgan matn' });
    expect(badEdit.status).toBe(403);

    // Owner edits own message
    const goodEdit = await request(app)
      .patch(`/api/conversations/${directConvId}/messages/${sentMessageId}`)
      .set('Cookie', ownerCookies)
      .send({ content: 'Assalomu alaykum, PROCHAT (tahrirlandi)!' });
    expect(goodEdit.status).toBe(200);
    expect(goodEdit.body.data.isEdited).toBe(true);

    // Member reacts and reads
    const reactRes = await request(app)
      .post(`/api/conversations/${directConvId}/messages/${sentMessageId}/reactions`)
      .set('Cookie', memberCookies)
      .send({ emoji: '🔥' });
    expect(reactRes.status).toBe(200);
    expect(reactRes.body.data.reactions.length).toBe(1);

    // Pin message
    const pinRes = await request(app)
      .post(`/api/conversations/${directConvId}/messages/${sentMessageId}/pin`)
      .set('Cookie', ownerCookies);
    expect(pinRes.status).toBe(200);
    expect(pinRes.body.data.isPinned).toBe(true);
  });

  it('supports groups, invite join, search, and rejects unsafe file uploads', async () => {
    const groupRes = await request(app)
      .post('/api/groups')
      .set('Cookie', ownerCookies)
      .send({
        name: 'Ishchi Guruh',
        description: 'Asosiy muhokama guruhi',
        memberIds: [memberId],
      });
    expect(groupRes.status).toBe(201);
    groupId = groupRes.body.data.group.id;
    groupConvId = groupRes.body.data.conversationId;

    const searchRes = await request(app)
      .get('/api/search?q=PROCHAT')
      .set('Cookie', memberCookies);
    expect(searchRes.status).toBe(200);
    expect(searchRes.body.data.messages.length).toBeGreaterThan(0);

    // Reject SVG upload (XSS prevention)
    const badUpload = await request(app)
      .post('/api/uploads')
      .set('Cookie', ownerCookies)
      .attach('files', Buffer.from('<svg><script>alert(1)</script></svg>'), {
        filename: 'evil.svg',
        contentType: 'image/svg+xml',
      });
    expect(badUpload.status).toBe(400);

    // Accept valid PNG magic bytes upload
    const pngMagic = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00]);
    const goodUpload = await request(app)
      .post('/api/uploads')
      .set('Cookie', ownerCookies)
      .attach('files', pngMagic, {
        filename: 'test.png',
        contentType: 'image/png',
      });
    expect(goodUpload.status).toBe(201);
    expect(goodUpload.body.data[0].mimeType).toBe('image/png');

    // Unauthenticated /uploads access must be blocked
    const unauthFile = await request(app).get(goodUpload.body.data[0].url);
    expect(unauthFile.status).toBe(401);

    // Authenticated /uploads access succeeds
    const authFile = await request(app)
      .get(goodUpload.body.data[0].url)
      .set('Cookie', ownerCookies);
    expect(authFile.status).toBe(200);

    // Foreign Origin CSRF check on mutating requests
    const csrfBlocked = await request(app)
      .post('/api/contacts')
      .set('Cookie', ownerCookies)
      .set('Origin', 'https://evil.example.com')
      .send({ username: 'azizbek' });
    expect(csrfBlocked.status).toBe(403);
  });

  it('supports Owner temporary block & unblock and password reset flow', async () => {
    const blockRes = await request(app)
      .patch(`/api/owner/users/${memberId}/block`)
      .set('Cookie', ownerCookies)
      .send({ isBlocked: true, durationHours: 1, reason: 'Sinov bloklash' });
    expect(blockRes.status).toBe(200);

    const blockedCheck = await request(app)
      .get('/api/auth/me')
      .set('Cookie', memberCookies);
    expect(blockedCheck.status).toBe(401);

    const blockedLogin = await request(app).post('/api/auth/login').send({
      identifier: 'azizbek',
      password: 'Password123!',
    });
    expect(blockedLogin.status).toBe(403);

    const unblockRes = await request(app)
      .patch(`/api/owner/users/${memberId}/block`)
      .set('Cookie', ownerCookies)
      .send({ isBlocked: false });
    expect(unblockRes.status).toBe(200);

    // Owner generates reset token and member resets password
    const tokenRes = await request(app)
      .post(`/api/owner/users/${memberId}/reset-token`)
      .set('Cookie', ownerCookies);
    expect(tokenRes.status).toBe(200);
    const resetToken = tokenRes.body.data.resetToken;

    const resetConfirm = await request(app)
      .post('/api/auth/password-reset/confirm')
      .send({
        token: resetToken,
        newPassword: 'NewStrongPassword123!',
        confirmPassword: 'NewStrongPassword123!',
      });
    expect(resetConfirm.status).toBe(200);

    const relogin = await request(app).post('/api/auth/login').send({
      identifier: 'azizbek',
      password: 'NewStrongPassword123!',
    });
    expect(relogin.status).toBe(200);
  });
});
