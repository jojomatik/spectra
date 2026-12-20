import type { Meta, StoryObj } from "@nuxtjs/storybook";
import StatusChip from "~/components/ui/StatusChip.vue";

const meta: Meta<typeof StatusChip> = {
  title: "Components/Status chip",
  component: StatusChip,
  args: { status: "changed" },
  decorators: [
    (story) => ({
      components: { story },
      template:
        '<div style="display: flex; justify-content: center; padding: 48px"><story /></div>',
    }),
  ],
  argTypes: {
    status: {
      control: "select",
      options: [
        "added",
        "approved",
        "changed",
        "pending",
        "rejected",
        "removed",
        "unchanged",
      ],
    },
    label: { control: "text" },
  },
};

export default meta;
type Story = StoryObj<typeof meta>;

export const Changed: Story = {};
export const Approved: Story = { args: { status: "approved" } };
export const Pending: Story = { args: { status: "pending" } };
export const Rejected: Story = { args: { status: "rejected" } };
