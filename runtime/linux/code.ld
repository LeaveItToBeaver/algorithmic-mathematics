/* Keep generated instructions in their own final, read-only executable load
   segment. The SDK linker can then move its file offset without changing
   the entry address or any of the static runtime's relocations. */
SECTIONS {
  .amtext ALIGN(CONSTANT(MAXPAGESIZE)) : { KEEP(*(.amtext)) }
}
INSERT AFTER .bss;
