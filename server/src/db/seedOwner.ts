import { prisma } from './prisma.js';
import { ensureDatabaseReady, stopEmbeddedDatabase } from './embeddedPg.js';
import { hashPassword } from '../utils/crypto.js';

async function main() {
  const email = process.env.OWNER_EMAIL?.trim().toLowerCase();
  const password = process.env.OWNER_PASSWORD;
  const username = (process.env.OWNER_USERNAME?.trim().toLowerCase() || 'owner').replace(/[^a-z0-9_]/g, '');
  const fullName = process.env.OWNER_FULL_NAME?.trim() || 'Platforma Asoschisi';

  if (!email || !password || password.length < 8) {
    console.error('OWNER_EMAIL va kamida 8 belgili OWNER_PASSWORD .env faylida ko‘rsatilishi shart.');
    process.exit(1);
  }

  await ensureDatabaseReady();

  const existingOwner = await prisma.user.findFirst({ where: { role: 'OWNER' } });
  if (existingOwner) {
    console.log(`Owner allaqachon mavjud: @${existingOwner.username}`);
    return;
  }

  const passwordHash = await hashPassword(password);
  const owner = await prisma.user.create({
    data: {
      email,
      username,
      passwordHash,
      role: 'OWNER',
      profile: {
        create: {
          fullName,
          bio: 'PROCHAT platformasi asoschisi va bosh administratori',
        },
      },
      settings: {
        create: {},
      },
    },
  });

  await prisma.systemSetting.upsert({
    where: { id: 'singleton' },
    create: { id: 'singleton' },
    update: {},
  });

  console.log(`Owner muvaffaqiyatli yaratildi: @${owner.username} (${owner.email})`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
    await stopEmbeddedDatabase();
  });
