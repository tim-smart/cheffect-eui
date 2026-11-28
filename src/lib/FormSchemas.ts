/**
 * Field schemas the recipe form shares: each decodes what an input holds,
 * a string, into the value a recipe stores.
 */
import type * as Arr from "effect/Array"
import * as Schema from "effect/Schema"
import * as SchemaTransformation from "effect/SchemaTransformation"
import { DurationFromMinutes } from "@/domain/Duration"
import { Rating } from "@/domain/Rating"

export const RequiredString = Schema.Trim.check(Schema.isNonEmpty()).annotate({
  message: "This field is required",
})

export const StringOrNull = Schema.Trim.pipe(
  Schema.decodeTo(
    Schema.NullOr(Schema.Trimmed.check(Schema.isNonEmpty())),
    SchemaTransformation.transform({
      decode: (value) => (value === "" ? null : value),
      encode: (value) => value ?? "",
    }),
  ),
)

export const NumberOrNull = Schema.Union([
  Schema.Finite,
  Schema.Literal(""),
  Schema.FiniteFromString,
  Schema.Null,
]).pipe(
  Schema.decodeTo(
    Schema.NullOr(Schema.Finite),
    SchemaTransformation.transform({
      decode: (value) => (typeof value === "number" ? value : null),
      encode: (value) => value,
    }),
  ),
)

export const DurationOrNull = NumberOrNull.pipe(
  Schema.decodeTo(Schema.NullOr(DurationFromMinutes)),
)

export const RatingOrNull = NumberOrNull.pipe(
  Schema.decodeTo(Schema.NullOr(Rating)),
)

export const LiteralsOrNull = <
  const Literals extends Arr.NonEmptyReadonlyArray<string>,
>(
  literals: Literals,
) =>
  Schema.Union([
    Schema.Literals(literals),
    Schema.Literal("").pipe(
      Schema.decodeTo(
        Schema.Null,
        SchemaTransformation.transform({
          decode: () => null,
          encode: () => "" as const,
        }),
      ),
    ),
  ])
