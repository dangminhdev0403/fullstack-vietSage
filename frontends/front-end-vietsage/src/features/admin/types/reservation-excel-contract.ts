import type { paths } from "@/generated/openapi/v1";

type Template = paths["/hotels/{hotelId}/reservations/excel/template"]["get"];
type Preview = paths["/hotels/{hotelId}/reservations/excel/preview"]["post"];
type Commit = paths["/hotels/{hotelId}/reservations/excel/commit"]["post"];

export type ReservationExcelTemplate = NonNullable<Template["responses"][200]["content"]["application/json"]["data"]>;
export type ReservationExcelPreview = NonNullable<Preview["responses"][200]["content"]["application/json"]["data"]>;
export type ReservationExcelResult = NonNullable<Commit["responses"][200]["content"]["application/json"]["data"]>;
export type ReservationExcelFile = NonNullable<Preview["requestBody"]>["content"]["application/json"];
export type ReservationExcelCommit = NonNullable<Commit["requestBody"]>["content"]["application/json"];

export type ReservationExcelResponses = {
  template: ReservationExcelTemplate;
  preview: ReservationExcelPreview;
  commit: ReservationExcelResult;
};
