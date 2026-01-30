import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Video } from "lucide-react";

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
                        href="#features"
                        className="transition-colors hover:text-foreground/80 text-foreground/60"
                    >
                        Features
                    </Link>
                    <Link
                        href="#how-it-works"
                        className="transition-colors hover:text-foreground/80 text-foreground/60"
                    >
                        How it Works
                    </Link>
                    <Link
                        href="#pricing"
                        className="transition-colors hover:text-foreground/80 text-foreground/60"
                    >
                        Pricing
                    </Link>
                </nav>
                <div className="ml-auto flex items-center space-x-4">
                    <Button variant="ghost" size="sm">
                        Log in
                    </Button>
                    <Button size="sm">Get Started</Button>
                </div>
            </div>
        </header>
    );
}
