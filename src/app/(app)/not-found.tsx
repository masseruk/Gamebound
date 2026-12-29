import { Empty, LinkButton } from "@/components/ui";
export default function NotFound() { return <div className="mx-auto max-w-2xl px-4 py-24"><Empty title="There is nothing on this page" action={<LinkButton href="/" tone="primary">Go home</LinkButton>}>It may have been merged, deleted or never existed.</Empty></div>; }
