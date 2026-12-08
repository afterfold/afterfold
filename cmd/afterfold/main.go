// Command afterfold is the afterfold CLI: a local-first context reliability
// layer for AI coding agents.
//
// The project is in milestone M0 (technical feasibility). Only `version` and
// `help` work today; the other commands are listed so the planned surface is
// visible, and they report that they are not implemented yet.
package main

import (
	"fmt"
	"io"
	"os"

	"github.com/afterfold/afterfold/internal/version"
)

// planned lists the commands from the specification that are not built yet,
// in the order they appear in `afterfold help`.
var planned = []struct{ name, summary string }{
	{"init", "Set up an agent integration (claude-code, pi)"},
	{"activate", "Leave shadow mode: start guiding compaction and recovering context"},
	{"shadow", "Return to shadow mode: observe and report, change nothing"},
	{"pin", "Guarantee that an item is tracked in the ledger"},
	{"ledger", "View, pin, unpin, retire or correct ledger items"},
	{"inspect", "Inspect a compaction and trace it back to source events"},
	{"recall", "Fetch an original captured event or ledger item by id"},
	{"search", "Search captured session history"},
	{"status", "Show session health signals"},
}

func main() {
	os.Exit(run(os.Args[1:], os.Stdout, os.Stderr))
}

func run(args []string, stdout, stderr io.Writer) int {
	if len(args) == 0 {
		usage(stdout)
		return 0
	}
	switch cmd := args[0]; cmd {
	case "help", "-h", "--help":
		usage(stdout)
		return 0
	case "version", "-v", "--version":
		fmt.Fprintf(stdout, "afterfold %s\n", version.Version)
		return 0
	default:
		for _, p := range planned {
			if p.name == cmd {
				fmt.Fprintf(stderr, "afterfold %s: not implemented yet (afterfold is pre-release)\n", cmd)
				return 2
			}
		}
		fmt.Fprintf(stderr, "afterfold: unknown command %q\nRun 'afterfold help' for usage.\n", cmd)
		return 2
	}
}

func usage(w io.Writer) {
	fmt.Fprint(w, `afterfold — context you can verify.

Usage:
  afterfold <command> [arguments]

Commands:
  help        Show this help
  version     Print the afterfold version

Planned (not implemented yet):
`)
	for _, p := range planned {
		fmt.Fprintf(w, "  %-11s %s\n", p.name, p.summary)
	}
}
