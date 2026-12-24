import Link from "next/link"
import { Video } from "lucide-react"

export function SiteFooter() {
    return (
        <footer className="py-6 md:px-8 md:py-0 border-t border-border/40">
            <div className="container flex flex-col items-center justify-between gap-4 md:h-24 md:flex-row">
                <div className="flex flex-col items-center gap-4 px-8 md:flex-row md:gap-2 md:px-0">
                    <Video className="h-6 w-6" />
                    <p className="text-center text-sm leading-loose text-muted-foreground md:text-left">
                        VidBuilder — beta editor; paid plans priced, payments opening soon. Follow progress in the{" "}
                        <a
                            href="https://github.com/Vibrano2/VidBuilder"
                            target="_blank"
                            rel="noreferrer"
                            className="font-medium underline underline-offset-4"
                        >
                            GitHub repository
                        </a>
                        .
                    </p>
                </div>
                <div className="flex gap-4">
                    <Link href="/editor?onboarding=1" className="text-sm font-medium hover:underline underline-offset-4">Guide</Link>
                    <Link href="/pricing" className="text-sm font-medium hover:underline underline-offset-4">Pricing</Link>
                    <Link href="/billing" className="text-sm font-medium hover:underline underline-offset-4">Billing</Link>
                    <Link href="/terms" className="text-sm font-medium hover:underline underline-offset-4">Terms</Link>
                    <Link href="/privacy" className="text-sm font-medium hover:underline underline-offset-4">Privacy</Link>
                </div>
            </div>
        </footer>
    )
}
