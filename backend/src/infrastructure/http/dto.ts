import { ApiProperty } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsDefined,
  IsEmail,
  IsIn,
  IsInt,
  IsObject,
  IsString,
  IsUUID,
  Length,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import {
  MAX_ORDER_LINES,
  MAX_QUANTITY_PER_LINE,
} from '../../domain/transaction/order-line.js';

/**
 * Request bodies. The global ValidationPipe checks them before any use case runs, and rejects
 * unknown fields (`forbidNonWhitelisted`), so a client cannot slip in a price or a total (D-005).
 * Limits match the database columns.
 */

/** Colombian mobile number: 10 digits starting with 3. */
const COLOMBIAN_MOBILE = /^3\d{9}$/;

/** Trims text fields, so "  Ana " and "Ana" are stored the same way. */
const trim = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim() : value;

export class CreateCustomerDto {
  @ApiProperty({ example: 'ana@mail.com' })
  @Transform(trim)
  @IsEmail()
  @MaxLength(254)
  email: string;

  @ApiProperty({ example: 'Ana Gómez' })
  @Transform(trim)
  @IsString()
  @Length(2, 120)
  fullName: string;

  @ApiProperty({ example: '3001234567' })
  @Matches(COLOMBIAN_MOBILE, {
    message: 'phone must be a Colombian mobile number',
  })
  phone: string;
}

export class OrderLineDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  productId: string;

  @ApiProperty({ minimum: 1, maximum: MAX_QUANTITY_PER_LINE, example: 1 })
  @IsInt()
  @Min(1)
  @Max(MAX_QUANTITY_PER_LINE)
  quantity: number;
}

export class DeliveryAddressDto {
  @ApiProperty({ example: 'Ana Gómez' })
  @Transform(trim)
  @IsString()
  @Length(2, 120)
  recipientName: string;

  @ApiProperty({ example: '3001234567' })
  @Matches(COLOMBIAN_MOBILE, {
    message: 'phone must be a Colombian mobile number',
  })
  phone: string;

  @ApiProperty({ example: 'Calle 10 # 20-30' })
  @Transform(trim)
  @IsString()
  @Length(5, 200)
  addressLine: string;

  @ApiProperty({ example: 'Medellín' })
  @Transform(trim)
  @IsString()
  @Length(2, 80)
  city: string;

  @ApiProperty({ example: 'Antioquia' })
  @Transform(trim)
  @IsString()
  @Length(2, 80)
  region: string;
}

export class CardSummaryDto {
  @ApiProperty({ enum: ['VISA', 'MASTERCARD'] })
  @IsIn(['VISA', 'MASTERCARD'])
  brand: string;

  @ApiProperty({ example: '4242' })
  @Matches(/^\d{4}$/, { message: 'lastFour must be 4 digits' })
  lastFour: string;
}

export class PaymentDto {
  @ApiProperty({
    description: 'Card token created in the browser with the public key',
  })
  @Transform(trim)
  @IsString()
  @Length(1, 100)
  cardToken: string;

  @ApiProperty({ minimum: 1, maximum: 36, example: 1 })
  @IsInt()
  @Min(1)
  @Max(36)
  installments: number;

  @ApiProperty({ description: 'Acceptance token of the end user policy' })
  @Transform(trim)
  @IsString()
  @Length(1, 2000)
  acceptanceToken: string;

  @ApiProperty({ description: 'Acceptance token of the personal data policy' })
  @Transform(trim)
  @IsString()
  @Length(1, 2000)
  personalDataAuthToken: string;

  @ApiProperty({ type: CardSummaryDto })
  @IsDefined()
  @IsObject()
  @ValidateNested()
  @Type(() => CardSummaryDto)
  card: CardSummaryDto;
}

export class CreateTransactionDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  customerId: string;

  @ApiProperty({ type: [OrderLineDto] })
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_ORDER_LINES)
  @ValidateNested({ each: true })
  @Type(() => OrderLineDto)
  items: OrderLineDto[];

  @ApiProperty({ type: DeliveryAddressDto })
  @IsDefined()
  @IsObject()
  @ValidateNested()
  @Type(() => DeliveryAddressDto)
  delivery: DeliveryAddressDto;

  @ApiProperty({ type: PaymentDto })
  @IsDefined()
  @IsObject()
  @ValidateNested()
  @Type(() => PaymentDto)
  payment: PaymentDto;
}

export class StockQueryDto {
  @ApiProperty({
    description: 'Comma separated product ids (1 to 50)',
    example:
      'd54229e2-7587-4740-b497-7e945c69407d,cc6c98e8-796c-488b-a161-769cc977bf2d',
  })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.split(',').map((id) => id.trim()) : value,
  )
  @ArrayMinSize(1)
  @ArrayMaxSize(50)
  @IsUUID('all', { each: true })
  productIds: string[];
}

export class UpdateDeliveryStatusDto {
  @ApiProperty({ enum: ['SHIPPED', 'DELIVERED'] })
  @IsIn(['SHIPPED', 'DELIVERED'])
  status: 'SHIPPED' | 'DELIVERED';
}
