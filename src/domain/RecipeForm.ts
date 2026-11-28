import * as DateTime from "effect/DateTime"
import {
  DurationOrNull,
  LiteralsOrNull,
  NumberOrNull,
  RatingOrNull,
  RequiredString,
  StringOrNull,
} from "@/lib/FormSchemas"
import * as Schema from "effect/Schema"
import * as SchemaTransformation from "effect/SchemaTransformation"
import {
  Ingredient,
  IngredientsComponent,
  Recipe,
  RecipeId,
  Step,
  Unit,
} from "@/domain/Recipe"
import { generateUuidBytes } from "@/lib/Id"

export const IngredientFormSchema = Schema.Struct({
  name: RequiredString,
  quantity: NumberOrNull,
  unit: LiteralsOrNull(Unit.literals),
})

export const IngredientsComponentFormSchema = Schema.Struct({
  name: RequiredString,
  ingredients: Schema.Array(IngredientFormSchema),
})

export const StepFormSchema = Schema.Struct({
  text: RequiredString,
  tips: Schema.Array(RequiredString),
})

export const RecipeFormSchema = Schema.Struct({
  title: RequiredString,
  imageUrl: StringOrNull,
  prepTime: DurationOrNull,
  cookingTime: DurationOrNull,
  servings: NumberOrNull,
  ingredients: Schema.Array(IngredientsComponentFormSchema),
  steps: Schema.Array(StepFormSchema),
  rating: RatingOrNull,
  sourceName: StringOrNull,
  sourceUrl: StringOrNull,
})

export const emptyIngredient: typeof IngredientFormSchema.Encoded = {
  name: "",
  quantity: "",
  unit: "",
}

export const emptyIngredientsComponent: typeof IngredientsComponentFormSchema.Encoded =
  {
    name: "",
    ingredients: [emptyIngredient, emptyIngredient, emptyIngredient],
  }

export const emptyStep: typeof StepFormSchema.Encoded = { text: "", tips: [] }

export const emptyRecipeForm: typeof RecipeFormSchema.Encoded = {
  title: "",
  imageUrl: "",
  prepTime: "",
  cookingTime: "",
  servings: "",
  ingredients: [emptyIngredientsComponent],
  steps: [emptyStep],
  rating: "",
  sourceName: "",
  sourceUrl: "",
}

const decodeFromForm = (
  input: typeof RecipeFormSchema.Type,
): ConstructorParameters<typeof Recipe>[0] => ({
  ...input,
  id: RecipeId.make(generateUuidBytes()),
  ingredients: input.ingredients.map(
    (c) =>
      new IngredientsComponent({
        ...c,
        ingredients: c.ingredients.map((i) => new Ingredient(i)),
      }),
  ),
  ingredientScale: 1,
  steps: input.steps.map((s) => new Step(s)),
  deletedAt: null,
  createdAt: DateTime.nowUnsafe(),
  updatedAt: DateTime.nowUnsafe(),
})

export const RecipeCreate = Schema.revealCodec(
  RecipeFormSchema.pipe(
    Schema.decodeTo(
      Schema.toType(Recipe.jsonCreate),
      SchemaTransformation.transform<
        typeof Recipe.jsonCreate.Type,
        typeof RecipeFormSchema.Type
      >({
        decode: decodeFromForm,
        encode: (recipe) => recipe,
      }),
    ),
  ),
)

export const RecipeInsert = Schema.revealCodec(
  Schema.toType(RecipeFormSchema).pipe(
    Schema.decodeTo(
      Schema.toType(Recipe),
      SchemaTransformation.transform<Recipe, typeof RecipeFormSchema.Type>({
        decode: (input) => Recipe.make(decodeFromForm(input)),
        encode: (recipe) => recipe,
      }),
    ),
  ),
)
