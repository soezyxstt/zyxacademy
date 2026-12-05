import {describe,expect,it} from 'bun:test';
import {readerMathControlName,resolveReaderBlockTitle} from '@/lib/materials/reader-toc';

describe('Article subsection headings',()=>{
  it('includes a visible fallback heading when author title is missing or blank',()=>{
    expect(resolveReaderBlockTitle(null,'Aktivasi Pengetahuan Awal','Ikhtisar')).toBe('Aktivasi Pengetahuan Awal');
    expect(resolveReaderBlockTitle('   ','Pengantar Masalah','Ikhtisar')).toBe('Pengantar Masalah');
  });
  it('preserves specific headings and omits generic theory headings',()=>{
    expect(resolveReaderBlockTitle('Peta bab','Pengantar Masalah','Ikhtisar')).toBe('Peta bab');
    expect(resolveReaderBlockTitle('Penjelasan inti','Penjelasan','Limit')).toBeNull();
  });
  it('omits repeated section titles and hidden boilerplate rather than inventing subsections',()=>{
    for(const title of ['Limit','Teori','Penjelasan','Representasi Konseptual','Representasi Matematis','Rumus dan syarat','Simbol, syarat, dan makna'])expect(resolveReaderBlockTitle(title,'Penjelasan','Limit')).toBeNull();
    expect(resolveReaderBlockTitle(null,'Representasi Matematis','Limit')).toBeNull();
  });
});


describe('Reader math control names',()=>{
  it('preserves complete equations without visible-source delimiters',()=>{
    expect(readerMathControlName('Contoh: $f(x)=x^3-3x$')).toBe('Contoh: f(x)=x^3-3x');
    expect(readerMathControlName(String.raw`Bandingkan \(x<0\) dan $$y>1$$`)).toBe('Bandingkan x<0 dan y>1');
  });
  it('leaves prose and literal code to the natural button name',()=>{
    expect(readerMathControlName('Membaca grafik')).toBeUndefined();
    expect(readerMathControlName('Teks literal: `$x$`')).toBeUndefined();
  });
});
