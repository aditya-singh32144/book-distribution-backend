import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import * as crypto from 'crypto';
import { ClientSession, Model, Types } from 'mongoose';
import { ErrorCode } from '../common/constants/error-codes';
import { AppException } from '../common/exceptions/app.exception';
import { CENTRE_CODE_ALPHABET } from '../common/validation/validation.constants';
import { Centre, CentreDocument } from './schemas/centre.schema';

@Injectable()
export class CentresService {
  constructor(
    @InjectModel(Centre.name)
    private readonly centreModel: Model<CentreDocument>,
  ) {}

  private generateCode(): string {
    let code = '';
    for (let i = 0; i < 6; i++) {
      code += CENTRE_CODE_ALPHABET[crypto.randomInt(0, CENTRE_CODE_ALPHABET.length)];
    }
    return code;
  }

  async findByCode(code: string, session?: ClientSession): Promise<CentreDocument> {
    const normalized = code.trim().toUpperCase();
    const centre = await this.centreModel
      .findOne({ code: normalized }, null, { session })
      .exec();
    if (!centre) {
      throw new AppException(
        404,
        ErrorCode.CENTRE_NOT_FOUND,
        'Centre not found.',
      );
    }
    return centre;
  }

  async createCentre(params: {
    name: string;
    createdBy: Types.ObjectId;
    session: ClientSession;
  }): Promise<CentreDocument> {
    for (let attempt = 0; attempt < 10; attempt++) {
      const code = this.generateCode();
      try {
        const [created] = await this.centreModel.create(
          [
            {
              name: params.name.trim(),
              code,
              createdBy: params.createdBy,
            },
          ],
          { session: params.session },
        );
        return created;
      } catch (err: unknown) {
        const mongoErr = err as { code?: number };
        if (mongoErr?.code === 11000) {
          continue;
        }
        throw err;
      }
    }

    throw new AppException(
      500,
      ErrorCode.INTERNAL_ERROR,
      'Could not generate a unique centre code.',
    );
  }

  async findOrCreateByArea(params: {
    city: string;
    state: string;
    createdBy: Types.ObjectId;
    session: ClientSession;
  }): Promise<CentreDocument> {
    var cleanCity = params.city.trim().replace(/\s+/g, ' ');
    const lowerCity = cleanCity.toLowerCase();
    if (
      ['lucknow', 'lukhnow', 'luckhnow', 'lakhnow', 'lakhnau', 'lko'].includes(
        lowerCity,
      )
    ) {
      cleanCity = 'Lucknow';
    }
    const cleanState = params.state.trim().replace(/\s+/g, ' ');
    const areaKey = `${cleanCity.toLowerCase()}|${cleanState.toLowerCase()}`;

    const existing = await this.centreModel
      .findOne({ areaKey }, null, { session: params.session })
      .exec();
    if (existing) {
      return existing;
    }

    for (let attempt = 0; attempt < 10; attempt++) {
      const code = this.generateCode();
      try {
        const [created] = await this.centreModel.create(
          [
            {
              name: `${cleanCity}, ${cleanState}`,
              code,
              areaKey,
              createdBy: params.createdBy,
            },
          ],
          { session: params.session },
        );
        return created;
      } catch (err: unknown) {
        const mongoErr = err as { code?: number; keyPattern?: Record<string, unknown> };
        if (mongoErr?.code === 11000) {
          if (mongoErr.keyPattern && 'areaKey' in mongoErr.keyPattern) {
            const raced = await this.centreModel
              .findOne({ areaKey }, null, { session: params.session })
              .exec();
            if (raced) return raced;
          }
          continue;
        }
        throw err;
      }
    }

    throw new AppException(
      500,
      ErrorCode.INTERNAL_ERROR,
      'Could not assign area centre.',
    );
  }
}
