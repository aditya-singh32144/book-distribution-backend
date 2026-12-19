import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectModel } from '@nestjs/mongoose';
import * as crypto from 'crypto';
import * as admin from 'firebase-admin';
import { Model } from 'mongoose';
import { Centre, CentreDocument } from '../centres/schemas/centre.schema';
import { User, UserDocument } from '../users/schemas/user.schema';
import {
  SheetDevotee,
  SheetDevoteeDocument,
} from './schemas/sheet-devotee.schema';
import {
  ParsedSheetDevotee,
  normalizeSheetPhone,
  parseDistributionLogRows,
} from './sheet-parser';

interface ServiceAccountCreds {
  client_email: string;
  private_key: string;
  project_id?: string;
}

@Injectable()
export class SheetsSyncService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(SheetsSyncService.name);
  private firebaseApp: admin.app.App | null = null;
  private creds: ServiceAccountCreds | null = null;
  private syncTimer: NodeJS.Timeout | null = null;
  private syncing = false;
  private lastSyncAt: string | null = null;
  private lastSyncedCount = 0;
  private lastMatchedUsers = 0;
  private lastError: string | null = null;

  constructor(
    private readonly config: ConfigService,
    @InjectModel(SheetDevotee.name)
    private readonly sheetDevoteeModel: Model<SheetDevoteeDocument>,
    @InjectModel(User.name)
    private readonly userModel: Model<UserDocument>,
    @InjectModel(Centre.name)
    private readonly centreModel: Model<CentreDocument>,
  ) {}

  onModuleInit(): void {
    const rawJson = this.config.get<string>('FIREBASE_SERVICE_ACCOUNT_JSON');
    if (rawJson && rawJson.trim().length > 0) {
      try {
        const parsed = JSON.parse(rawJson) as ServiceAccountCreds;
        this.creds = parsed;
        const appName = 'sheets-sync-admin';
        const existing = admin.apps.find((a) => a?.name === appName);
        this.firebaseApp =
          existing ??
          admin.initializeApp(
            {
              credential: admin.credential.cert(
                parsed as unknown as admin.ServiceAccount,
              ),
            },
            appName,
          );
      } catch (err) {
        this.logger.warn(
          `Invalid FIREBASE_SERVICE_ACCOUNT_JSON for SheetsSyncService: ${(err as Error).message}`,
        );
      }
    }

    const sheetId = this.getSheetId();
    if (!sheetId || !this.creds) {
      return;
    }

    // Run initial sync asynchronously so app startup never blocks.
    void this.syncNow().catch((err) => {
      this.lastError = (err as Error).message;
      this.logger.warn(`Initial Google Sheet sync failed: ${this.lastError}`);
    });

    const intervalMs =
      this.config.get<number>('GOOGLE_SHEET_SYNC_INTERVAL_MS') ?? 300_000;
    this.syncTimer = setInterval(() => {
      void this.syncNow().catch((err) => {
        this.lastError = (err as Error).message;
        this.logger.warn(`Periodic Google Sheet sync failed: ${this.lastError}`);
      });
    }, intervalMs);
    this.syncTimer.unref();
  }

  getSyncStatus() {
    return {
      hasSheetId: this.getSheetId().length > 0,
      hasCreds: this.creds !== null,
      hasFirestore: this.firebaseApp !== null,
      syncing: this.syncing,
      lastSyncAt: this.lastSyncAt,
      lastSyncedCount: this.lastSyncedCount,
      lastMatchedUsers: this.lastMatchedUsers,
      lastError: this.lastError,
    };
  }

  onModuleDestroy(): void {
    if (this.syncTimer) {
      clearInterval(this.syncTimer);
      this.syncTimer = null;
    }
  }

  private getSheetId(): string {
    return (this.config.get<string>('GOOGLE_SHEET_ID') ?? '').trim();
  }

  private async getReadOnlyAccessToken(): Promise<string> {
    if (!this.creds) {
      throw new Error('Service account credentials are not configured.');
    }
    const now = Math.floor(Date.now() / 1000);
    const header = Buffer.from(
      JSON.stringify({ alg: 'RS256', typ: 'JWT' }),
    ).toString('base64url');
    const claim = Buffer.from(
      JSON.stringify({
        iss: this.creds.client_email,
        scope: 'https://www.googleapis.com/auth/spreadsheets.readonly',
        aud: 'https://oauth2.googleapis.com/token',
        exp: now + 3600,
        iat: now,
      }),
    ).toString('base64url');

    const unsigned = `${header}.${claim}`;
    const signer = crypto.createSign('RSA-SHA256');
    signer.update(unsigned);
    signer.end();
    const signature = signer.sign(this.creds.private_key, 'base64url');
    const assertion = `${unsigned}.${signature}`;

    const res = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
        assertion,
      }),
    });

    if (!res.ok) {
      throw new Error(`Google OAuth token failed with HTTP ${res.status}`);
    }
    const json = (await res.json()) as { access_token?: string };
    if (!json.access_token) {
      throw new Error('Google OAuth response missing access_token');
    }
    return json.access_token;
  }

  private async fetchDistributionLogRows(sheetId: string): Promise<string[][]> {
    const token = await this.getReadOnlyAccessToken();
    const range = encodeURIComponent('Distribution Log!A1:DZ');
    const url = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(sheetId)}/values/${range}`;
    const res = await fetch(url, {
      method: 'GET',
      headers: { Authorization: `Bearer ${token}` },
    });

    if (!res.ok) {
      throw new Error(
        `Google Sheets API read failed (HTTP ${res.status}). Ensure the sheet is shared as Viewer with ${this.creds?.client_email ?? 'the service account'}.`,
      );
    }

    const json = (await res.json()) as { values?: string[][] };
    return json.values ?? [];
  }

  async syncNow(): Promise<{
    syncedCount: number;
    matchedUsers: number;
  }> {
    const sheetId = this.getSheetId();
    if (!sheetId || !this.creds) {
      return { syncedCount: 0, matchedUsers: 0 };
    }
    if (this.syncing) {
      return { syncedCount: 0, matchedUsers: 0 };
    }

    this.syncing = true;
    try {
      const rows = await this.fetchDistributionLogRows(sheetId);
      const devotees = parseDistributionLogRows(rows);
      const now = new Date();

      for (const item of devotees) {
        if (!item.phoneNumber) continue;
        await this.sheetDevoteeModel.findOneAndUpdate(
          { phoneNumber: item.phoneNumber },
          {
            $set: {
              name: item.name,
              facilitator: item.facilitator,
              teamClass: item.teamClass,
              dailyTarget: item.dailyTarget,
              totalDistributed: item.totalDistributed,
              dailyCounts: item.dailyCounts,
              syncedAt: now,
            },
          },
          { upsert: true, new: true },
        );
      }

      const matchedUsers = await this.reconcileUsersAndFirestore(devotees);
      this.lastSyncAt = now.toISOString();
      this.lastSyncedCount = devotees.length;
      this.lastMatchedUsers = matchedUsers;
      this.lastError = null;
      this.logger.log(
        `Google Sheet sync complete: ${devotees.length} devotees synced, ${matchedUsers} registered users linked.`,
      );
      return { syncedCount: devotees.length, matchedUsers };
    } catch (err) {
      this.lastError = (err as Error).message;
      throw err;
    } finally {
      this.syncing = false;
    }
  }

  private async reconcileUsersAndFirestore(
    devotees: ParsedSheetDevotee[],
  ): Promise<number> {
    let matchedCount = 0;
    const centres = await this.centreModel.find().exec();
    const firestore = this.firebaseApp?.firestore() ?? null;

    // Ensure campaign marathon exists in Firestore for each centre.
    if (firestore) {
      for (const centre of centres) {
        const cid = centre._id.toString();
        await firestore
          .collection('marathons')
          .doc(`${cid}_campaign_2026_2027`)
          .set(
            {
              centreId: cid,
              name: 'Book Distribution Campaign',
              startDateKey: '2026-10-20',
              endDateKey: '2027-01-31',
              centreTarget: 7211,
              active: true,
            },
            { merge: true },
          );
      }
    }

    for (const item of devotees) {
      const tenDigits = item.phoneNumber
        ? item.phoneNumber.replace('+91', '')
        : null;
      const users = tenDigits
        ? await this.userModel
            .find({ mobileNumber: { $regex: `${tenDigits}$` } })
            .exec()
        : [];

      if (users.length > 0) {
        matchedCount += users.length;
        for (const user of users) {
          await this.applyParsedDevoteeToUser(user, item);
        }
      }

      // Sync unregistered sheet devotees (including rows without a phone number yet)
      // to Firestore for every centre so every area admin sees all devotees.
      if (firestore && centres.length > 0) {
        const registeredCentreIds = new Set(
          users.map((u) => u.centreId.toString()),
        );
        const nameSlug = item.name
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '_')
          .replace(/^_|_$/g, '')
          .slice(0, 32);
        const keySuffix = tenDigits ?? `nophone_${nameSlug || 'devotee'}`;

        for (const centre of centres) {
          const cid = centre._id.toString();
          if (registeredCentreIds.has(cid)) continue;

          const placeholderUid = `${cid}_sheet_${keySuffix}`;
          await firestore
            .collection('users')
            .doc(placeholderUid)
            .set(
              {
                name: item.name,
                phone: item.phoneNumber ?? '',
                role: 'devotee',
                centreId: cid,
                teamId: item.teamClass || null,
                photoUrl: null,
                active: true,
                dailyTarget: item.dailyTarget,
                facilitator: item.facilitator,
                source: 'google_sheet',
              },
              { merge: true },
            );

          await this.writeSheetDailyStatsToFirestore(
            firestore,
            cid,
            placeholderUid,
            item.name,
            item.dailyCounts,
          );
        }
      }
    }

    return matchedCount;
  }

  /**
   * Fast (~5ms) MongoDB-only profile sync from `sheetDevotees`, plus
   * non-blocking background Firestore sync so login/register/me stay instant.
   */
  async syncUserProfileFromSheet(
    user: UserDocument,
    options: { awaitFirestore?: boolean } = {},
  ): Promise<void> {
    const normalized = normalizeSheetPhone(user.mobileNumber);
    if (!normalized) return;

    const sheetDoc = await this.sheetDevoteeModel
      .findOne({ phoneNumber: normalized })
      .exec();
    if (!sheetDoc) return;

    let changed = false;
    if (sheetDoc.name && user.fullName !== sheetDoc.name) {
      user.fullName = sheetDoc.name;
      changed = true;
    }
    if (sheetDoc.teamClass && user.teamId !== sheetDoc.teamClass) {
      user.teamId = sheetDoc.teamClass;
      changed = true;
    }
    if (changed) {
      await user.save();
    }

    const dailyCountsObj: Record<string, number> = {};
    if (sheetDoc.dailyCounts) {
      for (const [k, v] of sheetDoc.dailyCounts.entries()) {
        dailyCountsObj[k] = v;
      }
    }

    const parsedItem: ParsedSheetDevotee = {
      phoneNumber: sheetDoc.phoneNumber,
      name: sheetDoc.name,
      facilitator: sheetDoc.facilitator,
      teamClass: sheetDoc.teamClass,
      dailyTarget: sheetDoc.dailyTarget,
      totalDistributed: sheetDoc.totalDistributed,
      dailyCounts: dailyCountsObj,
    };

    const firestoreTask = this.syncUserFirestoreOnly(user, parsedItem).catch(
      (err) => {
        this.logger.warn(
          `Background Firestore sync failed for uid=${user._id.toString()}: ${(err as Error).message}`,
        );
      },
    );

    if (options.awaitFirestore) {
      await firestoreTask;
    } else {
      void firestoreTask;
    }
  }

  private async applyParsedDevoteeToUser(
    user: UserDocument,
    item: ParsedSheetDevotee,
  ): Promise<void> {
    let changed = false;
    if (item.name && user.fullName !== item.name) {
      user.fullName = item.name;
      changed = true;
    }
    if (item.teamClass && user.teamId !== item.teamClass) {
      user.teamId = item.teamClass;
      changed = true;
    }
    if (changed) {
      await user.save();
    }

    await this.syncUserFirestoreOnly(user, item);
  }

  private async syncUserFirestoreOnly(
    user: UserDocument,
    item: ParsedSheetDevotee,
  ): Promise<void> {

    const firestore = this.firebaseApp?.firestore() ?? null;
    if (!firestore) return;

    const uid = user._id.toString();
    const centreId = user.centreId.toString();

    const phoneStr = item.phoneNumber ?? user.mobileNumber;
    await firestore
      .collection('users')
      .doc(uid)
      .set(
        {
          name: item.name,
          phone: phoneStr,
          role: user.role,
          centreId,
          teamId: item.teamClass || user.teamId || null,
          active: user.accountStatus === 'active',
          dailyTarget: item.dailyTarget,
          facilitator: item.facilitator,
        },
        { merge: true },
      );

    await this.writeSheetDailyStatsToFirestore(
      firestore,
      centreId,
      uid,
      item.name,
      item.dailyCounts,
    );

    // Clean up placeholder sheet_<10digits> and <centreId>_sheet_<10digits> if present.
    const tenDigits = phoneStr.replace('+91', '');
    for (const placeholderUid of [
      `sheet_${tenDigits}`,
      `${centreId}_sheet_${tenDigits}`,
    ]) {
      await firestore
        .collection('users')
        .doc(placeholderUid)
        .delete()
        .catch(() => undefined);

      const staleStats = await firestore
        .collection('dailyStats')
        .where('devoteeId', '==', placeholderUid)
        .get()
        .catch(() => null);
      if (staleStats && !staleStats.empty) {
        const batch = firestore.batch();
        for (const doc of staleStats.docs) {
          batch.delete(doc.ref);
        }
        await batch.commit().catch(() => undefined);
      }
    }
  }

  private async writeSheetDailyStatsToFirestore(
    firestore: admin.firestore.Firestore,
    centreId: string,
    devoteeId: string,
    devoteeName: string,
    dailyCounts: Record<string, number>,
  ): Promise<void> {
    const entries = Object.entries(dailyCounts);
    if (entries.length === 0) return;

    const batch = firestore.batch();
    for (const [dateKey, count] of entries) {
      if (count <= 0) continue;
      const docRef = firestore
        .collection('dailyStats')
        .doc(`${dateKey}_${devoteeId}`);
      batch.set(
        docRef,
        {
          centreId,
          devoteeId,
          devoteeName,
          dateKey,
          books: count,
          source: 'google_sheet',
        },
        { merge: true },
      );
    }
    await batch.commit().catch(() => undefined);
  }
}
