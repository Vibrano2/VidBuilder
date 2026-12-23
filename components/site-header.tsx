import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Video } from "lucide-react";
import { AccountMenu } from "@/components/auth/account-menu";

export function SiteHeader() {
    return (
        <header className="sticky top-0 z-50 w-full border-b border-border/40 bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/60">
            <div className="container flex h-14 max-w-screen-2xl items-center">
                <Link href="/" className="mr-6 flex items-center space-x-2">
                    <Video className="h-6 w-6" />
                    <span className="hidden font-bold sm:inline-block">
                        VidBuilder
                    </span>
                </Link>
                <nav className="flex items-center space-x-6 text-sm font-medium">
                    <Link
                        href="/#features"
                        className="transition-colors hover:text-foreground/80 text-foreground/60"
                    >
                        Features
                    </Link>
                    <Link
                        href="/#how-it-works"
                        className="transition-colors hover:text-foreground/80 text-foreground/60"
                    >
                        How it will work
                    </Link>
                    <Link
                        href="/pricing"
                        className="transition-colors hover:text-foreground/80 text-foreground/60"
                    >
                        Pricing
                    </Link>
                    <Link
                        href="/schedule"
                        className="transition-colors hover:text-foreground/80 text-foreground/60"
                    >
                        Schedule
                    </Link>
                    <Link
                        href="/#early-access"
                        className="hidden transition-colors hover:text-foreground/80 text-foreground/60 sm:inline-block"
                    >
                        Early access
                    </Link>
                </nav>
                <div className="ml-auto flex items-center space-x-2">
                    <AccountMenu />
                    <Button asChild size="sm">
                        <Link href="/editor">Open editor</Link>
                    </Button>
                </div>
            </div>
        </header>
    );
}
