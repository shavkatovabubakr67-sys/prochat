import { z } from 'zod';

const usernameRegex = /^[a-zA-Z0-9_]{3,32}$/;

export const ownerBootstrapSchema = z
  .object({
    fullName: z.string().trim().min(2, 'Ism va familiya kamida 2 ta belgidan iborat bo‘lishi kerak').max(80),
    username: z
      .string()
      .trim()
      .toLowerCase()
      .regex(usernameRegex, 'Username faqat lotin harflari, raqam va _ belgisidan (3-32) iborat bo‘lishi kerak'),
    email: z.string().trim().toLowerCase().email('Email manzili noto‘g‘ri formatda'),
    password: z.string().min(8, 'Parol kamida 8 ta belgidan iborat bo‘lishi kerak').max(128),
    confirmPassword: z.string(),
  })
  .refine((d) => d.password === d.confirmPassword, {
    message: 'Parol va tasdiqlash paroli mos kelmadi',
    path: ['confirmPassword'],
  });

export const registerSchema = z
  .object({
    fullName: z.string().trim().min(2, 'Ism va familiya kamida 2 ta belgidan iborat bo‘lishi kerak').max(80),
    username: z
      .string()
      .trim()
      .toLowerCase()
      .regex(usernameRegex, 'Username faqat lotin harflari, raqam va _ belgisidan (3-32) iborat bo‘lishi kerak'),
    email: z.string().trim().toLowerCase().email('Email manzili noto‘g‘ri formatda'),
    password: z.string().min(6, 'Parol juda qisqa').max(128),
    confirmPassword: z.string(),
    inviteCode: z.string().trim().min(4, 'Taklif kodi majburiy').max(64),
  })
  .refine((d) => d.password === d.confirmPassword, {
    message: 'Parol va tasdiqlash paroli mos kelmadi',
    path: ['confirmPassword'],
  });

export const loginSchema = z.object({
  identifier: z.string().trim().min(2, 'Email yoki username kiriting').max(120),
  password: z.string().min(1, 'Parolni kiriting').max(128),
});

export const passwordResetRequestSchema = z.object({
  email: z.string().trim().toLowerCase().email('To‘g‘ri email manzilini kiriting'),
});

export const passwordResetConfirmSchema = z
  .object({
    token: z.string().trim().min(10, 'Tiklash kodi yaroqsiz'),
    newPassword: z.string().min(8, 'Yangi parol kamida 8 ta belgidan iborat bo‘lishi kerak').max(128),
    confirmPassword: z.string(),
  })
  .refine((d) => d.newPassword === d.confirmPassword, {
    message: 'Parollar bir xil emas',
    path: ['confirmPassword'],
  });

export const createInviteSchema = z.object({
  label: z.string().trim().max(80).optional(),
  targetEmail: z.string().trim().toLowerCase().email('Email noto‘g‘ri').optional().or(z.literal('')),
  assignedRole: z.enum(['MEMBER', 'MODERATOR']).default('MEMBER'),
  maxUses: z.number().int().min(1).max(100000).nullable().optional(),
  expiresInHours: z.number().int().min(1).max(8760).nullable().optional(),
});

export const createUserByOwnerSchema = z.object({
  fullName: z.string().trim().min(2).max(80),
  username: z.string().trim().toLowerCase().regex(usernameRegex, 'Username noto‘g‘ri'),
  email: z.string().trim().toLowerCase().email('Email noto‘g‘ri'),
  password: z.string().min(8).max(128),
  role: z.enum(['MEMBER', 'MODERATOR']).default('MEMBER'),
});

export const blockUserSchema = z.object({
  isBlocked: z.boolean(),
  durationHours: z.number().int().min(1).max(87600).nullable().optional(),
  reason: z.string().trim().max(240).optional(),
});

export const updateProfileSchema = z.object({
  fullName: z.string().trim().min(2, 'Ism kamida 2 ta belgi bo‘lsin').max(80).optional(),
  username: z.string().trim().toLowerCase().regex(usernameRegex, 'Username noto‘g‘ri').optional(),
  bio: z.string().trim().max(300, 'Bio 300 belgidan oshmasligi kerak').optional(),
  statusText: z.string().trim().max(80).optional(),
});

export const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1, 'Joriy parolni kiriting'),
    newPassword: z.string().min(8, 'Yangi parol kamida 8 ta belgi bo‘lishi kerak').max(128),
    confirmPassword: z.string(),
  })
  .refine((d) => d.newPassword === d.confirmPassword, {
    message: 'Yangi parollar mos kelmadi',
    path: ['confirmPassword'],
  });

export const updateUserSettingsSchema = z.object({
  theme: z.enum(['system', 'dark', 'light']).optional(),
  lastSeenVisibility: z.enum(['EVERYONE', 'CONTACTS', 'NOBODY']).optional(),
  profilePhotoVisibility: z.enum(['EVERYONE', 'CONTACTS', 'NOBODY']).optional(),
  callPermission: z.enum(['EVERYONE', 'CONTACTS', 'NOBODY']).optional(),
  readReceiptsEnabled: z.boolean().optional(),
  notificationsEnabled: z.boolean().optional(),
  soundEnabled: z.boolean().optional(),
});

export const updateSystemSettingsSchema = z.object({
  platformName: z.string().trim().min(2).max(40).optional(),
  inviteOnly: z.boolean().optional(),
  maxUploadSizeMb: z.number().int().min(1).max(200).optional(),
  minPasswordLength: z.number().int().min(6).max(32).optional(),
  allowGroupCreation: z.boolean().optional(),
  allowCalls: z.boolean().optional(),
  allowVoiceMessages: z.boolean().optional(),
  sessionTtlDays: z.number().int().min(1).max(365).optional(),
});

export const createGroupSchema = z.object({
  name: z.string().trim().min(2, 'Guruh nomi kamida 2 ta belgi bo‘lsin').max(80),
  description: z.string().trim().max(500).default(''),
  memberIds: z.array(z.string()).default([]),
  allowMemberInvites: z.boolean().default(true),
  onlyAdminsCanMessage: z.boolean().default(false),
});

export const updateGroupSchema = z.object({
  name: z.string().trim().min(2).max(80).optional(),
  description: z.string().trim().max(500).optional(),
  allowMemberInvites: z.boolean().optional(),
  onlyAdminsCanMessage: z.boolean().optional(),
});

export const groupMemberRoleSchema = z.object({
  role: z.enum(['ADMIN', 'MODERATOR', 'MEMBER']),
  canPinMessages: z.boolean().optional(),
  canDeleteMessages: z.boolean().optional(),
  canManageMembers: z.boolean().optional(),
  canManageVoice: z.boolean().optional(),
});

export const sendMessageSchema = z.object({
  type: z.enum(['TEXT', 'IMAGE', 'VIDEO', 'AUDIO', 'VOICE', 'FILE']).default('TEXT'),
  content: z.string().max(10000).default(''),
  replyToId: z.string().nullable().optional(),
  forwardedFromId: z.string().nullable().optional(),
  attachments: z
    .array(
      z.object({
        fileName: z.string().max(255),
        storedName: z.string().max(255),
        mimeType: z.string().max(120),
        sizeBytes: z.number().int().positive(),
        url: z.string().max(500),
        durationSec: z.number().nonnegative().nullable().optional(),
        waveform: z.array(z.number().int().min(0).max(100)).max(120).optional(),
      })
    )
    .default([]),
});

export const editMessageSchema = z.object({
  content: z.string().trim().min(1, 'Xabar matni bo‘sh bo‘lmasligi kerak').max(10000),
});

export const reactionSchema = z.object({
  emoji: z.string().trim().min(1).max(16),
});

export const forwardMessageSchema = z.object({
  targetConversationIds: z.array(z.string()).min(1, 'Kamida bitta suhbat tanlang').max(20),
});

export const addContactSchema = z.object({
  userId: z.string().optional(),
  username: z.string().trim().toLowerCase().optional(),
  nickname: z.string().trim().max(60).optional(),
});
