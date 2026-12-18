import {
  Body,
  Controller,
  Get,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Res,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import {
  GetCustomerUseCase,
  UpsertCustomerUseCase,
} from '../../application/use-cases/customer.use-cases.js';
import { toHttpException } from './api-error.js';
import { CreateCustomerDto } from './dto.js';
import { toCustomerView } from './views.js';

@ApiTags('customers')
@Controller('customers')
export class CustomersController {
  constructor(
    private readonly upsertCustomer: UpsertCustomerUseCase,
    private readonly getCustomer: GetCustomerUseCase,
  ) {}

  /** 201 when the email is new, 200 when it already existed (the name and phone are updated). */
  @Post()
  async upsert(
    @Body() body: CreateCustomerDto,
    @Res({ passthrough: true }) response: Response,
  ) {
    const { customer, created } = await this.upsertCustomer.execute(body);
    response.status(created ? HttpStatus.CREATED : HttpStatus.OK);
    return toCustomerView(customer);
  }

  @Get(':id')
  async findOne(@Param('id', ParseUUIDPipe) id: string) {
    const result = await this.getCustomer.execute(id);
    if (!result.ok) throw toHttpException(result.error);
    return toCustomerView(result.value);
  }
}
