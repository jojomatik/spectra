import { defineComponent } from "vue";
import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import PasswordInputField from "../../app/components/ui/PasswordInputField.vue";

const TextFieldStub = defineComponent({
  name: "v-text-field",
  props: {
    modelValue: { type: String, default: "" },
    label: { type: String, default: "" },
    type: { type: String, default: "text" },
  },
  emits: ["update:modelValue"],
  template:
    '<label><span>{{ label }}</span><input :type="type" :value="modelValue" @input="$emit(\'update:modelValue\', $event.target.value)" /></label>',
});

describe("PasswordInputField", () => {
  it("renders a password input with its label and current value", () => {
    const wrapper = mount(PasswordInputField, {
      props: { modelValue: "spectra-secret", label: "Password" },
      global: {
        components: { "v-text-field": TextFieldStub },
        stubs: { VTextField: TextFieldStub },
      },
    });

    expect(wrapper.get("label").text()).toBe("Password");
    expect(wrapper.get("input").attributes("type")).toBe("password");
    expect((wrapper.get("input").element as HTMLInputElement).value).toBe(
      "spectra-secret",
    );
  });

  it("emits model updates from the underlying Vuetify field", async () => {
    const wrapper = mount(PasswordInputField, {
      props: { modelValue: "", label: "Password" },
      global: {
        components: { "v-text-field": TextFieldStub },
        stubs: { VTextField: TextFieldStub },
      },
    });

    await wrapper.get("input").setValue("updated");

    expect(wrapper.emitted("update:modelValue")).toEqual([["updated"]]);
  });
});
