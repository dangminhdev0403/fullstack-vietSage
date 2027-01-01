import { ApiProperty } from "@nestjs/swagger";
import { salesStatusSchema, type SalesStatus } from "../domain/schemas/sales.schema";

export class VietRadarLeadDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  batchId!: string;

  @ApiProperty()
  market!: string;

  @ApiProperty()
  hotelName!: string;

  @ApiProperty({ type: String, nullable: true })
  address!: string | null;

  @ApiProperty({ type: String, nullable: true })
  phone!: string | null;

  @ApiProperty({ type: String, nullable: true })
  website!: string | null;

  @ApiProperty({ type: String, format: "date" })
  firstSeen!: string;

  @ApiProperty({ type: "integer", nullable: true })
  roomCount!: number | null;

  @ApiProperty({ type: String, nullable: true })
  roomCountSourceUrl!: string | null;

  @ApiProperty({ type: String, nullable: true, description: "Trạng thái hoạt động của cơ sở" })
  businessStatus!: string | null;

  @ApiProperty({ enum: salesStatusSchema.options })
  status!: SalesStatus;

  @ApiProperty({ type: String, nullable: true })
  assigneeId!: string | null;

  @ApiProperty({ type: String, nullable: true })
  assigneeName!: string | null;

  @ApiProperty()
  ownedByMe!: boolean;

  @ApiProperty({ type: String, nullable: true })
  notes!: string | null;

  @ApiProperty({ type: String, format: "date-time", nullable: true })
  nextFollowUpAt!: string | null;
}

export class VietRadarLeadPageDto {
  @ApiProperty({ type: [VietRadarLeadDto] })
  items!: VietRadarLeadDto[];

  @ApiProperty({ type: "integer" })
  total!: number;

  @ApiProperty({ type: "integer" })
  page!: number;

  @ApiProperty({ type: "integer" })
  limit!: number;
}
