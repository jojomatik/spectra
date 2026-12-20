import type { Meta, StoryObj } from "@nuxtjs/storybook";
import LoginSheet from "~/components/ui/LoginSheet.vue";

const meta: Meta<typeof LoginSheet> = {
  title: "Components/LoginSheet",
  component: LoginSheet,
  args: {},
  decorators: [
    (story) => ({
      components: { story },
      template:
        '<div class="panel" style="max-width: 440px; margin: 48px auto; padding: 24px"><story /></div>',
    }),
  ],
  argTypes: {
    onLogin: {},
  },
};

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {};
