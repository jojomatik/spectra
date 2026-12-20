import type { Meta, StoryObj } from "@nuxtjs/storybook";
import PasswordInputField from "~/components/ui/PasswordInputField.vue";

const meta: Meta<typeof PasswordInputField> = {
  title: "Spectra/Password input",
  component: PasswordInputField,
  args: {
    modelValue: "",
    label: "Password",
  },
  decorators: [
    (story) => ({
      components: { story },
      template:
        '<div class="panel" style="max-width: 440px; margin: 48px auto; padding: 24px"><story /></div>',
    }),
  ],
  argTypes: {
    modelValue: { control: "text" },
    label: { control: "text" },
  },
};

export default meta;
type Story = StoryObj<typeof meta>;

export const Empty: Story = {};

export const Filled: Story = {
  args: { modelValue: "spectra-example-password" },
};
