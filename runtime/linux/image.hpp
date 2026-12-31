#pragma once
#include <elf.h>
#include <cstring>
#include <stdexcept>
#include <string>

namespace am {
// The static link puts am_entry in a one-byte segment after all other
// mappings. Keep its virtual address, move its file content past the ELF
// metadata and give it exactly the number of bytes the program needs.
template<typename T>
inline T headerAt(const std::string& image, uint64_t start, unsigned i) {
    if (start > image.size() || (image.size()-start)/sizeof(T) <= i)
        throw std::runtime_error("truncated runtime ELF");
    T h;
    std::memcpy(&h, image.data()+start+i*sizeof(T), sizeof(T));
    return h;
}
inline void installCode(std::string& image, uint32_t base, uint32_t offset, const std::string& code) {
    const auto eh=headerAt<Elf64_Ehdr>(image,0,0);
    if (std::memcmp(eh.e_ident,ELFMAG,SELFMAG) || eh.e_ident[EI_CLASS]!=ELFCLASS64 ||
        eh.e_ident[EI_DATA]!=ELFDATA2LSB || eh.e_machine!=EM_X86_64 || eh.e_type!=ET_EXEC ||
        eh.e_phentsize!=sizeof(Elf64_Phdr) || eh.e_shentsize!=sizeof(Elf64_Shdr))
        throw std::runtime_error("invalid runtime ELF");
    size_t pos=0;
    bool found=false;
    for (unsigned i=0;i<eh.e_phnum;++i) {
        auto h=headerAt<Elf64_Phdr>(image,eh.e_phoff,i);
        if (h.p_type!=PT_LOAD) continue;
        if (h.p_vaddr!=base) {
            if (h.p_vaddr>base || h.p_memsz>base-h.p_vaddr)
                throw std::runtime_error("AM64 code must be the final load segment");
            continue;
        }
        if (found || h.p_flags!=(PF_R|PF_X) || h.p_offset!=offset ||
            h.p_filesz!=1 || h.p_memsz!=1 || h.p_align<4096 || h.p_align>(1<<21) ||
            (h.p_align & (h.p_align-1)) || base%h.p_align)
            throw std::runtime_error("expected isolated executable AM64 segment");
        pos=(image.size()+h.p_align-1) & ~(h.p_align-1);
        h.p_offset=pos;
        h.p_filesz=h.p_memsz=code.size();
        std::memcpy(image.data()+eh.e_phoff+i*sizeof(h),&h,sizeof(h));
        found=true;
    }
    if (!found) throw std::runtime_error("missing AM64 segment");
    for (unsigned i=0;i<eh.e_shnum;++i) {
        auto h=headerAt<Elf64_Shdr>(image,eh.e_shoff,i);
        if (h.sh_type!=SHT_PROGBITS || h.sh_addr!=base || h.sh_offset!=offset ||
            h.sh_size!=1 || h.sh_flags!=(SHF_EXECINSTR|SHF_ALLOC)) continue;
        h.sh_offset=pos;
        h.sh_size=code.size();
        std::memcpy(image.data()+eh.e_shoff+i*sizeof(h),&h,sizeof(h));
        image.resize(pos);
        image.append(code);
        return;
    }
    throw std::runtime_error("missing AM64 section");
}
} // namespace am
