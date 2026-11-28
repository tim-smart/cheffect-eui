import * as Schema from "effect/Schema"
import * as LocalSetting from "../../lib/LocalSetting.ts"

// The grocery list this device is showing; `null` is the default list.
export const groceryCurrentList = LocalSetting.make({
  key: "cheffect:groceryCurrentList",
  schema: Schema.NullOr(Schema.String),
  defaultValue: () => null,
})
